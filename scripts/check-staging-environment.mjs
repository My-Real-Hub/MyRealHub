#!/usr/bin/env node
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

/** @param {{productionSupabaseProjectRef: string, stagingSupabaseProjectRef: string | null}} manifest @param {string} linkedRef */
export function assertStagingProject(manifest, linkedRef) {
  const staging = manifest.stagingSupabaseProjectRef;
  if (!staging || !/^[a-z]{20}$/.test(staging) || staging === manifest.productionSupabaseProjectRef
    || linkedRef !== staging) {
    throw new Error("Staging target guard failed. No database command was issued.");
  }
  return staging;
}

function main() {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== "--apply-fence") || args.length > 1) throw new Error("Use no arguments or --apply-fence.");
  const manifest = JSON.parse(readFileSync(join(root, "config/deployment-environments.json"), "utf8"));
  const workdir = join(root, "audit-artifacts/r10/staging-workdir");
  const linkedRef = readFileSync(join(workdir, "supabase/.temp/project-ref"), "utf8").trim();
  const projectRef = assertStagingProject(manifest, linkedRef);
  const cli = join(root, "node_modules/supabase/dist/supabase.js");

  function query(file) {
    // Database authentication stays inside the installed Supabase CLI.
    // No passwords, connection strings or tokens enter command arguments.
    const result = spawnSync(process.execPath, [cli, "--workdir", workdir, "db", "query", "--linked", "--file", file, "--output", "json"],
      { cwd: root, encoding: "utf8", timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
    if (result.error || result.status !== 0) throw new Error("Staging database check failed; private CLI diagnostics were suppressed.");
    return JSON.parse(result.stdout);
  }
  if (args.includes("--apply-fence")) query(join(root, "supabase/environments/staging/fence.sql"));
  const result = query(join(root, "supabase/environments/staging/verify.sql"));
  const rows = result.rows ?? result;
  const state = rows[0]?.staging_environment;
  if (!state) throw new Error("Staging verification returned an unexpected result.");
  const expectedVersions = readdirSync(join(root, "supabase/migrations"))
    .filter(name => /^\d+_.*\.sql$/.test(name)).map(name => name.split("_")[0]).sort();
  const passed = JSON.stringify(state.migration_versions) === JSON.stringify(expectedVersions)
    && state.active_schedules === 0 && state.dispatch_enabled === false
    && state.file_cleanup_enabled === false && state.account_erasure_enabled === false
    && state.worker_signing_secret_present === false && state.signing_key_fenced === true
    && state.dispatcher_fenced === true && state.pending_http_requests === 0;
  const evidence = { project_ref: projectRef, checked_at: new Date().toISOString(), passed, ...state };
  writeFileSync(join(root, "audit-artifacts/r10/checkpoint2/staging-environment.json"), JSON.stringify(evidence, null, 2) + "\n");
  console.log(JSON.stringify({ project_ref: projectRef, passed, migration_count: expectedVersions.length,
    active_schedules: state.active_schedules, dispatch_enabled: state.dispatch_enabled,
    pending_http_requests: state.pending_http_requests }));
  if (!passed) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { main(); } catch (error) {
    console.error(error instanceof Error ? error.message : "Staging verification failed.");
    process.exitCode = 1;
  }
}
