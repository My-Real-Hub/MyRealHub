import "server-only";

import { createHmac } from "node:crypto";
import { isIP } from "node:net";

type Environment = Record<string, string | undefined>;
export class NetworkIdentityUnavailable extends Error {
  constructor() { super("Location search is temporarily unavailable. Please try again later."); }
}
export function canonicalNetworkAddress(value: string): string | null {
  if (value !== value.trim() || value.includes(",") || value.length > 64 || !/^[0-9a-f:.]+$/i.test(value) || !isIP(value)) return null;
  if (isIP(value) === 4) return "v4:" + value;
  // URL normalizes compressed/expanded IPv6 and embedded IPv4 to hex words.
  const normalized = new URL("http://[" + value + "]/").hostname.slice(1,-1);
  const sides = normalized.split("::");
  const left = sides[0] ? sides[0].split(":") : [];
  const right = sides[1] ? sides[1].split(":") : [];
  const groups = sides.length === 2 ? [...left,...Array(8-left.length-right.length).fill("0"),...right] : left;
  if (groups.length !== 8) return null;
  const words = groups.map(word=>parseInt(word,16));
  if (words.slice(0,5).every(word=>word===0) && words[5]===65535) {
    return "v4:" + [words[6]>>8,words[6]&255,words[7]>>8,words[7]&255].join(".");
  }
  // Group IPv6 privacy-address rotation within the same /64 into one budget.
  return "v6:" + words.slice(0,4).map(word=>word.toString(16)).join(":") + "::/64";
}
export function networkQuotaSubject(
  incoming: Pick<Headers,"get">,
  environment: Environment = process.env,
): string {
  let network: string | null = null;
  if (environment.VERCEL === "1") {
    const address = incoming.get("x-vercel-forwarded-for");
    network = address ? canonicalNetworkAddress(address) : null;
  } else if (environment.NODE_ENV === "development") {
    // Local dev is one shared loopback subject; every caller-supplied forwarding
    // header is ignored. Production outside a trusted Vercel edge fails closed.
    network = "v4:127.0.0.1";
  }
  if (!network) throw new NetworkIdentityUnavailable();
  const dedicated = environment.ABUSE_NETWORK_HASH_KEY?.trim();
  const serviceKey = environment.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const key = dedicated || serviceKey ||
    (environment.NODE_ENV === "development" ? "myrealhub-local-only-network-key-v1" : "");
  if (key.length < 32 || /^(your-|placeholder)/i.test(key)) throw new NetworkIdentityUnavailable();
  return createHmac("sha256",key).update("myrealhub:network-quota:v1:" + network).digest("hex");
}

