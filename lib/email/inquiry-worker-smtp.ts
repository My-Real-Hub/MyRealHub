import "server-only";
import nodemailer from "nodemailer";
import { createHmac } from "node:crypto";
import { Socket } from "node:net";
import { domainToASCII } from "node:url";
import { normalizeEmail, validateEmail } from "@/lib/auth/validation";
import { getSmtpConfig } from "./config";
import {
  buildProviderInquiryNotificationEmail,
  buildProviderInquiryRelayEmail,
  getProviderConversationUrl,
} from "./provider-inquiries";

export type InquiryEmailJob = {
  id: string;
  contact_request_id: string;
  notification_kind: "relay" | "inbox_alert";
  recipient_email: string;
  idempotency_key: string;
  lease_token: string;
  lease_expires_at: string;
  attempt_count: number;
  message_snapshot: {
    provider_name: string; sender_name: string; sender_email: string;
    sender_phone: string | null; subject: string; message: string;
  };
  delivery_payload: unknown;
};
export type PreparedInquiryEmail = {
  version: 1;
  recipient: string;
  from_address: string;
  message_id: string;
  transport_binding: string;
  raw_base64: string;
};
export type InquirySmtpResult =
  | { outcome: "accepted"; errorCode: null }
  | { outcome: "temporary_failure" | "permanent_failure" | "unknown"; errorCode: string; retryAfterSeconds?: number };
export class InquiryEmailPreparationError extends Error {
  constructor(readonly code: "worker_configuration_invalid" | "sender_configuration_changed" | "payload_invalid") {
    super(code);
  }
}

function smtpConfig() {
  const config = getSmtpConfig();
  const production = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL_ENV);
  // Only Resend provides the selected SMTP idempotency contract. A loopback
  // transport is allowed solely for isolated development/testing.
  if (!config || (config.host.toLowerCase() !== "smtp.resend.com" &&
    (production || !["127.0.0.1", "localhost", "::1"].includes(config.host.toLowerCase())))) {
    throw new InquiryEmailPreparationError("worker_configuration_invalid");
  }
  return config;
}
function senderAddress(from: string) {
  const match = /^(?:[^<>\r\n;,]+<([^<>\r\n;,]+)>|([^<>\r\n;,]+))$/.exec(from);
  const value = normalizeEmail(match?.[1] ?? match?.[2] ?? "");
  if (validateEmail(value)) throw new InquiryEmailPreparationError("worker_configuration_invalid");
  const at = value.lastIndexOf("@");
  return value.slice(0, at) + "@" + domainToASCII(value.slice(at + 1));
}
function canonicalRecipient(value: string) {
  const normalized = normalizeEmail(value);
  const at = normalized.lastIndexOf("@");
  return normalized.slice(0, at) + "@" + domainToASCII(normalized.slice(at + 1));
}
function binding(config: ReturnType<typeof smtpConfig>, secret: string) {
  return createHmac("sha256", secret).update(JSON.stringify([
    config.host.toLowerCase(), config.port, config.secure, config.auth?.user ?? "",
    config.auth?.pass ?? "", senderAddress(config.from),
  ])).digest("hex");
}

export async function prepareInquiryEmail(job: InquiryEmailJob, secret: string): Promise<PreparedInquiryEmail> {
  const config = smtpConfig();
  const input = job.message_snapshot;
  if (!input || typeof input.provider_name !== "string" ||
    typeof input.sender_name !== "string" || typeof input.subject !== "string" ||
    typeof input.message !== "string" || typeof input.sender_email !== "string" ||
    validateEmail(input.sender_email) || validateEmail(job.recipient_email)) {
    throw new InquiryEmailPreparationError("payload_invalid");
  }
  let conversationUrl: string;
  try { conversationUrl = getProviderConversationUrl(job.contact_request_id); }
  catch { throw new InquiryEmailPreparationError("worker_configuration_invalid"); }
  const emailInput = {
    conversationUrl,
    providerName: input.provider_name, senderName: input.sender_name, senderEmail: input.sender_email,
    senderPhone: input.sender_phone, subject: input.subject, message: input.message, recipientEmail: job.recipient_email,
  };
  const message = job.notification_kind === "relay"
    ? buildProviderInquiryRelayEmail(emailInput) : buildProviderInquiryNotificationEmail(emailInput);
  const fromAddress = senderAddress(config.from);
  const messageId = "<inquiry-" + job.idempotency_key + "@myrealhub.ca>";
  const compiler = nodemailer.createTransport({
    streamTransport: true, buffer: true, newline: "windows", disableFileAccess: true, disableUrlAccess: true,
  });
  try {
    const result = await compiler.sendMail({
      ...message, from: config.from, date: new Date(), messageId,
      envelope: { from: fromAddress, to: [job.recipient_email] },
      headers: { "Resend-Idempotency-Key": job.idempotency_key },
    });
    if (!Buffer.isBuffer(result.message) || result.message.length > 150_000) {
      throw new InquiryEmailPreparationError("payload_invalid");
    }
    return {
      version: 1, recipient: job.recipient_email, from_address: fromAddress,
      message_id: messageId, transport_binding: binding(config, secret), raw_base64: result.message.toString("base64"),
    };
  } finally {
    compiler.close();
  }
}

export function validatePreparedInquiryEmail(value: unknown, job: InquiryEmailJob, secret: string): PreparedInquiryEmail {
  const config = smtpConfig();
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new InquiryEmailPreparationError("payload_invalid");
  const data = value as PreparedInquiryEmail;
  if (data.version !== 1 || data.recipient !== job.recipient_email ||
    data.message_id !== "<inquiry-" + job.idempotency_key + "@myrealhub.ca>" ||
    typeof data.from_address !== "string" || validateEmail(data.from_address) ||
    typeof data.raw_base64 !== "string" || data.raw_base64.length > 200_000 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data.raw_base64)) throw new InquiryEmailPreparationError("payload_invalid");
  const raw = Buffer.from(data.raw_base64, "base64");
  const headers = raw.toString("utf8").split("\r\n\r\n")[0];
  if (raw.toString("base64") !== data.raw_base64 ||
    headers.match(/^Resend-Idempotency-Key:\s*([^\r\n]+)$/im)?.[1] !== job.idempotency_key ||
    headers.match(/^Message-ID:\s*([^\r\n]+)$/im)?.[1] !== data.message_id ||
    !headers.match(/^Date:\s*[^\r\n]+$/im)) throw new InquiryEmailPreparationError("payload_invalid");
  if (data.from_address !== senderAddress(config.from) || data.transport_binding !== binding(config, secret)) {
    throw new InquiryEmailPreparationError("sender_configuration_changed");
  }
  return data;
}

export function classifyInquirySmtpError(error: unknown): InquirySmtpResult {
  const details = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const responseCode = typeof details.responseCode === "number" ? details.responseCode : 0;
  if (details.code === "EAUTH" || [530, 534, 535, 538].includes(responseCode)) {
    return { outcome: "permanent_failure", errorCode: "smtp_authentication_failed" };
  }
  if (responseCode >= 500 && responseCode < 600) {
    return { outcome: "permanent_failure", errorCode: "smtp_permanent_rejection" };
  }
  if (responseCode >= 400 && responseCode < 500) {
    const response = typeof details.response === "string" ? details.response.slice(0, 4096) : "";
    const hint = /(?:retry[ -]after|try again in)\s+(\d{1,6})\s*(?:seconds?|s)\b/i.exec(response);
    return {
      outcome: "temporary_failure", errorCode: "smtp_temporary_failure",
      ...(hint && Number(hint[1]) > 0 ? { retryAfterSeconds: Number(hint[1]) } : {}),
    };
  }
  // A broken connection or missing acceptance information may follow remote
  // acceptance. Keep that uncertainty; never call it a definite unsent result.
  return { outcome: "unknown", errorCode: "smtp_outcome_unknown" };
}

export async function sendPreparedInquiryEmail(
  value: PreparedInquiryEmail, job: InquiryEmailJob, secret: string, timeoutMs = 20_000,
): Promise<InquirySmtpResult> {
  const payload = validatePreparedInquiryEmail(value, job, secret);
  const config = smtpConfig();
  const socket = new Socket();
  const transport = nodemailer.createTransport({
    ...config, socket, tls: { minVersion: "TLSv1.2", servername: config.host, rejectUnauthorized: true },
    dnsTimeout: 5_000, connectionTimeout: 10_000, greetingTimeout: 5_000, socketTimeout: 10_000,
    disableFileAccess: true, disableUrlAccess: true, logger: false, debug: false,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      transport.sendMail({
        envelope: { from: payload.from_address, to: [payload.recipient] },
        raw: Buffer.from(payload.raw_base64, "base64"),
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          socket.destroy();
          reject(new Error("SMTP worker deadline"));
        }, Math.max(1, Math.min(timeoutMs, 20_000)));
      }),
    ]);
    const accepted: unknown = result.accepted;
    const rejected: unknown = result.rejected;
    const one = Array.isArray(accepted) && accepted.length === 1 ? accepted[0] : null;
    const address = typeof one === "string" ? one : one?.address;
    if (typeof address === "string" && canonicalRecipient(address) === canonicalRecipient(payload.recipient) &&
      Array.isArray(rejected) && rejected.length === 0) return { outcome: "accepted", errorCode: null };
    return { outcome: "unknown", errorCode: "smtp_outcome_unknown" };
  } catch (error) {
    return classifyInquirySmtpError(error);
  } finally {
    clearTimeout(timer);
    socket.destroy();
    transport.close();
  }
}
