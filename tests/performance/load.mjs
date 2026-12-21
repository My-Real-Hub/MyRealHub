// Self-contained real-Supabase load run. No hosted target or environment file input.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
assert.ok(args.every(arg => ["--smoke", "--seo"].includes(arg)), "Use only --smoke and/or --seo");
const parent = realpathSync(tmpdir());
const work = mkdtempSync(join(parent, "myrealhub-directory-load-"));
const project = "myrealhub-r11-load-" + Date.now() + "-" + process.pid;
const output = resolve(root, "audit-artifacts/r11/checkpoint3", project);
mkdirSync(output, { recursive: true });
const env = {};
for (const key of ["PATH", "PATHEXT", "SystemRoot", "ComSpec", "TEMP", "TMP", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA"]) {
  if (process.env[key]) env[key] = process.env[key];
}
Object.assign(env, { NEXT_TELEMETRY_DISABLED: "1", INQUIRY_EMAIL_WORKER_ENABLED: "false" });
const cli = join(root, "node_modules/supabase/dist/supabase.js");
const docker = "docker";
let stackStarted = false;
let cleanupPassed = true;
let portBase;
function copy(path) {
  assert.ok(!/(^|\/)\.env(\.|$)/.test(path));
  assert.ok(lstatSync(join(root, path)).isFile());
  mkdirSync(dirname(join(work, path)), { recursive: true });
  copyFileSync(join(root, path), join(work, path));
}
function command(executable, args, options = {}) {
  return execFileSync(executable, args, { cwd: work, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });
}
function sql(statement) {
  return command(docker, ["exec", "-i", "supabase_db_" + project, "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", "-At"],
    { input: statement, stdio: ["pipe", "pipe", "pipe"], timeout: 180000 }).trim();
}
async function localPort(port) {
  await new Promise((resolvePort, reject) => {
    const server = createServer(); server.once("error", reject);
    server.listen(port, "127.0.0.1", () => server.close(resolvePort));
  });
}
async function visibleNode(args, extraEnv = env) {
  await new Promise((resolveCommand, reject) => {
    const child = spawn(process.execPath, args, { cwd: work, env: extraEnv, stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", code => code === 0 ? resolveCommand() : reject(new Error("Isolated command failed: " + args[0])));
  });
}
try {
  await localPort(3290);
  for (const candidate of [57000,58000,59000,60000,61000,62000]) {
    try {
      await Promise.all([20,21,22,23,24,27,29].map(suffix => localPort(candidate + suffix)));
      portBase = candidate; break;
    } catch (error) { if (!["EACCES", "EADDRINUSE"].includes(error.code)) throw error; }
  }
  assert.ok(portBase, "No available private local port range");
  assert.equal(JSON.parse(readFileSync(join(root, "node_modules/supabase/package.json"), "utf8")).version, "2.101.0");
  const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "app", "components", "config", "lib", "public", "types",
    "instrumentation.ts", "next.config.ts", "package.json", "package-lock.json", "postcss.config.mjs", "proxy.ts", "tsconfig.json"], { cwd: root, encoding: "utf8" });
  for (const path of tracked.split("\0").filter(Boolean)) copy(path);
  for (const name of ["load-measure.mjs", "load-fixture.sql", "seo-sitemap-check.mjs"]) copy("tests/performance/" + name);
  const migrations = readdirSync(join(root, "supabase/migrations")).filter(name => name.endsWith(".sql")).sort();
  assert.equal(migrations.length,63);
  for (const name of migrations) copy("supabase/migrations/" + name);
  const templates = readdirSync(join(root, "supabase/templates"));
  for (const name of templates) copy("supabase/templates/" + name);
  let config = readFileSync(join(root, "supabase/config.toml"), "utf8");
  config = config.replace(/^project_id = .+$/m, 'project_id = "' + project + '"')
    .replace(/\b543(\d\d)\b/g, (_, suffix) => String(portBase + Number(suffix)));
  assert.match(config, /\[db\.seed\][^\[]*enabled = false/);
  writeFileSync(join(work, "supabase/config.toml"), config);
  mkdirSync(join(work, "supabase/.temp"), { recursive: true });
  writeFileSync(join(work, "supabase/.temp/postgres-version"), "17.11.0.006");
  assert.ok(!readdirSync(join(work, "supabase/.temp")).includes("project-ref"));
  console.log("Starting fresh local Supabase; source migrations only, no demo seed or hosted link.");
  stackStarted = true;
  cleanupPassed = false;
  command(process.execPath, [cli, "--workdir", work, "start", "--exclude", "studio,realtime,storage,imgproxy,edge-runtime,analytics,vector,meta,inbucket"], { timeout: 240000 });
  const status = JSON.parse(command(process.execPath, [cli, "--workdir", work, "status", "--output", "json"]));
  assert.equal(status.API_URL, "http://127.0.0.1:" + (portBase + 21));
  assert.equal(new URL(status.DB_URL).hostname, "127.0.0.1");
  assert.equal(new URL(status.DB_URL).port, String(portBase + 22));
  assert.ok(status.ANON_KEY && status.SERVICE_ROLE_KEY);
  const installed = JSON.parse(sql("select json_agg(version order by version) from supabase_migrations.schema_migrations;"));
  assert.deepEqual(installed, migrations.map(name => name.split("_")[0]));
  assert.equal(sql("select count(*) from auth.users;"), "0");
  console.log("Seeding 10,000 synthetic listings with real triggers, row policies and API limits.");
  sql(readFileSync(join(work, "tests/performance/load-fixture.sql"), "utf8"));
  assert.equal(sql("select count(*)||','||count(*) filter(where status='active') from public.provider_profiles;"), "10000,9500");
  assert.equal(sql("select count(*) from cron.job where active;"), "0");
  assert.equal(sql("select enabled from app_private.inquiry_email_dispatch_control where singleton;"), "f");
  assert.equal(sql("select count(*) from net.http_request_queue;"), "0");
  Object.assign(env, { NEXT_PUBLIC_SUPABASE_URL: status.API_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
    APP_BASE_URL: "http://127.0.0.1:3290", NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3290" });
  console.log("Installing the application lockfile and building an isolated production-mode app.");
  await visibleNode([process.env.npm_execpath, "ci", "--prefer-offline", "--no-audit", "--no-fund"]);
  await visibleNode(["node_modules/next/dist/bin/next", "build"]);
  const runtimeEnv = {
    ...env, VERCEL: "1", SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    R11_LOAD_PROJECT: project, R11_LOAD_REPORT_DIRECTORY: output,
    R11_LOAD_SOURCE_HEAD: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  };
  if (args.includes("--seo")) await visibleNode(["--conditions=react-server", "--import", "tsx", "tests/performance/seo-sitemap-check.mjs"], runtimeEnv);
  await visibleNode(["tests/performance/load-measure.mjs", ...args.filter(arg => arg !== "--seo")], runtimeEnv);
} catch (error) {
  // Child stderr/stdout can contain local connection credentials. Do not print it.
  console.error("Local load run stopped:", error.code ?? error.name, error.message?.split("\n")[0].replace(/eyJ\S+|postgres(?:ql)?:\/\/\S+/g, "[redacted]"));
  if (error.stderr) writeFileSync(join(output, "setup-error.log"), String(error.stderr)
    .replace(/eyJ[A-Za-z0-9_.-]+|sb_(?:secret|publishable)_[A-Za-z0-9_-]+|postgres(?:ql)?:\/\/\S+/g, "[redacted]"));
  process.exitCode = 1;
} finally {
  if (stackStarted) {
    try {
      command(process.execPath, [cli, "--workdir", work, "stop", "--project-id", project, "--no-backup"], { timeout: 90000 });
      cleanupPassed = true;
    } catch { console.error("Local stack cleanup needs review for", project); process.exitCode = 1; }
  }
  writeFileSync(join(output, "cleanup.json"), JSON.stringify({ project, cleanupPassed, otherProjectsStopped: false }, null, 2) + "\n");
  // Check the exact private temporary directory before recursive Windows deletion.
  assert.equal(dirname(work), parent);
  assert.equal(realpathSync(work), work);
  assert.ok(work.startsWith(join(parent, "myrealhub-directory-load-")));
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
  console.log("Isolated cleanup", cleanupPassed ? "passed" : "not confirmed");
}
