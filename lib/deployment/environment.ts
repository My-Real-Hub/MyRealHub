import environments from "../../config/deployment-environments.json";

type Environment = Record<string, string | undefined>;

function origin(value: string | undefined) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
    return url.origin;
  } catch {
    return null;
  }
}

function loopback(value: string | null) {
  if (!value) return false;
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol)
    && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

function legacyKeyProjectRef(key: string | undefined) {
  if (!key || key.split(".").length !== 3) return null;
  try {
    const payload: unknown = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8"));
    if (typeof payload === "object" && payload !== null && "ref" in payload && typeof payload.ref === "string") {
      return payload.ref;
    }
  } catch {
    // This is configuration consistency checking, not JWT authentication.
  }
  return null;
}

export function getEnvironmentIsolationProblems(env: Environment): string[] {
  const problems: string[] = [];
  const production = env.VERCEL_ENV === "production";
  const preview = env.VERCEL_ENV === "preview";
  const url = origin(env.NEXT_PUBLIC_SUPABASE_URL);
  const productionBackend = `https://${environments.productionSupabaseProjectRef}.supabase.co`;
  const stagingBackend = environments.stagingSupabaseProjectRef
    ? `https://${environments.stagingSupabaseProjectRef}.supabase.co` : null;

  if (production && url !== productionBackend) problems.push("production_backend_mismatch");
  if (!production && url === productionBackend) problems.push("production_backend_outside_production");
  if (preview && (!stagingBackend || url !== stagingBackend)) problems.push("preview_backend_mismatch");
  if (!production && !preview && url && url !== stagingBackend && !loopback(url) && env.CI !== "true") {
    problems.push("development_backend_mismatch");
  }
  if (env.NEXT_PUBLIC_SUPABASE_URL?.trim() && !url) problems.push("supabase_url_invalid");

  const expectedRef = production ? environments.productionSupabaseProjectRef
    : url === stagingBackend ? environments.stagingSupabaseProjectRef : null;
  for (const key of ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) {
    const keyRef = legacyKeyProjectRef(env[key]);
    if (keyRef && ((expectedRef && keyRef !== expectedRef)
      || (!production && keyRef === environments.productionSupabaseProjectRef))) {
      problems.push(`${key.toLowerCase()}_project_mismatch`);
    }
  }

  for (const key of ["APP_BASE_URL", "NEXT_PUBLIC_SITE_URL"]) {
    const value = env[key]?.trim();
    if (!value) continue;
    const website = origin(value);
    if (!website) problems.push(`${key.toLowerCase()}_invalid`);
    else if (production && website !== environments.productionOrigin) problems.push(`${key.toLowerCase()}_production_mismatch`);
    else if (!production && ["myrealhub.ca", "www.myrealhub.ca"].includes(new URL(website).hostname)) {
      problems.push(`${key.toLowerCase()}_production_origin`);
    }
  }

  if (!production && !loopback(url)) {
    if (env.INQUIRY_EMAIL_WORKER_ENABLED === "true") problems.push("nonproduction_worker_must_be_disabled");
    if (env.INQUIRY_EMAIL_WORKER_SECRET?.trim()) problems.push("nonproduction_worker_secret_must_be_absent");
    if (env.SMTP_PASSWORD?.trim() || env.SMTP_USER?.trim() || env.SMTP_HOST?.trim()) {
      problems.push("nonproduction_smtp_must_be_absent");
    }
  } else if (!production && env.SMTP_HOST?.trim()
    && !["localhost", "127.0.0.1", "::1", "[::1]"].includes(env.SMTP_HOST.trim())) {
    problems.push("local_smtp_must_use_mail_capture");
  }
  return problems;
}

export function assertEnvironmentIsolation(env: Environment) {
  const problems = getEnvironmentIsolationProblems(env);
  if (problems.length) {
    // Never include values: even a malformed URL can contain credentials.
    throw new Error(`Environment isolation check failed: ${problems.join(", ")}. See docs/r10-staging-runbook.md.`);
  }
}
