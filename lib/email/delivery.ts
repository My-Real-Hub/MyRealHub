import "server-only";

import nodemailer from "nodemailer";
import type { SendMailOptions } from "nodemailer";
import { domainToASCII } from "node:url";
import { normalizeEmail, validateEmail } from "@/lib/auth/validation";
import { getSmtpConfig } from "./config";

export type SendEmailInput = {
  html: string;
  replyTo?: string;
  subject: string;
  text: string;
  to: string;
};

export type EmailDeliveryResult =
  | {
      ok: true;
    }
  | {
      ok: false;
      error: string;
    };

let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;

export function getEmailDeliveryConfigurationError() {
  return getSmtpConfig()
    ? null
    : "Email delivery is not configured for this environment.";
}

export async function sendEmail({
  html,
  replyTo,
  subject,
  text,
  to,
}: SendEmailInput): Promise<EmailDeliveryResult> {
  if (validateEmail(to) || (replyTo && validateEmail(replyTo))) {
    return { ok: false, error: "Email delivery failed." };
  }
  const smtpConfig = getSmtpConfig();

  if (!smtpConfig) {
    return {
      ok: false,
      error: "Email delivery is not configured for this environment.",
    };
  }

  transporter ??= nodemailer.createTransport({
    auth: smtpConfig.auth,
    host: smtpConfig.host,
    port: smtpConfig.port,
    secure: smtpConfig.secure,
    requireTLS: smtpConfig.requireTLS,
    tls: { minVersion: "TLSv1.2" },
    // Bound SMTP waits and keep transport diagnostics private. SMTP acceptance
    // still needs a separate real-inbox check.
    dnsTimeout: 10000,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  const mailOptions: SendMailOptions = {
    from: smtpConfig.from,
    html,
    replyTo,
    subject,
    text,
    to,
  };

  try {
    const result = await transporter.sendMail(mailOptions);
    const accepted: unknown = result.accepted;
    const rejected: unknown = result.rejected;
    const recipient = Array.isArray(accepted) && accepted.length === 1 ? accepted[0] : null;
    const address = typeof recipient === "string" ? recipient : recipient?.address;
    const canonical = (value: string) => {
      const normalized = normalizeEmail(value);
      const separator = normalized.lastIndexOf("@");
      return normalized.slice(0, separator) + "@" + domainToASCII(normalized.slice(separator + 1));
    };
    if (typeof address !== "string" || canonical(address) !== canonical(to)
      || !Array.isArray(rejected) || rejected.length !== 0) {
      throw new Error("Recipient acceptance was not confirmed");
    }

    return { ok: true };
  } catch {
    // SMTP diagnostics can contain recipient addresses and credentials.
    console.error("MyRealHub email delivery failed");

    return {
      ok: false,
      error: "Email delivery failed.",
    };
  }
}
