// Run via npm --prefix tests/performance run baseline. No .env, project links,
// build output, dependencies or local credentials are copied into the build.
import { execFileSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const parent = realpathSync(tmpdir());
const work = mkdtempSync(join(parent, "myrealhub-directory-"));
const suite = join(work, "tests/performance");
const env = {};
for (const key of ["PATH", "PATHEXT", "SystemRoot", "ComSpec", "TEMP", "TMP", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA"]) {
  if (process.env[key]) env[key] = process.env[key];
}
Object.assign(env, {
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3191",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "directory-fixture-only",
  INQUIRY_EMAIL_WORKER_ENABLED: "false",
});
function run(cwd, ...args) {
  execFileSync(process.execPath, args, { cwd, env, stdio: "inherit" });
}
function copy(path) {
  const src = join(root, path);
  if (/(^|\/)\.env(\.|$)/.test(path)) throw new Error("Environment files are excluded");
  if (!lstatSync(src).isFile()) throw new Error("Expected regular source file");
  mkdirSync(dirname(join(work, path)), { recursive: true });
  copyFileSync(src, join(work, path));
}

try {
  const sources = execFileSync("git", ["ls-files", "-z", "--", "app", "components", "config",
    "lib", "public", "types", "instrumentation.ts", "next.config.ts", "package.json",
    "package-lock.json", "postcss.config.mjs", "proxy.ts", "tsconfig.json"],
  { cwd: root, encoding: "utf8" });
  for (const path of sources.split("\0").filter(Boolean)) copy(path);
  copy("supabase/migrations/20261220010000_paginate_provider_directory.sql");
  for (const name of ["package.json", "package-lock.json", "fixture.mjs", "measure.mjs", "directory.sql"]) {
    copy("tests/performance/" + name);
  }
  for (const cwd of [work, suite]) {
    run(cwd, process.env.npm_execpath, "ci", "--prefer-offline", "--no-audit", "--no-fund");
  }
  run(work, "node_modules/next/dist/bin/next", "build");
  run(work, "tests/performance/measure.mjs", ...process.argv.slice(2));
} finally {
  // Only the fresh, private workspace created by this process.
  if (dirname(work) !== parent || realpathSync(work) !== work) throw new Error("Unexpected cleanup path");
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
}
