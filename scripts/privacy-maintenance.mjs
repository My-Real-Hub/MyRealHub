import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { CASE_ROOT, PROJECT_REF, REPO_ROOT, validId, verifyMigrationFiles } from './lib/data-request.mjs';
import { PrivacyMaintenanceError, beginErasure, finishErasure, privacyRpc, redactAndClean, runFileCleanup } from './lib/privacy-maintenance.mjs';

const args = process.argv.slice(2);
const command = args.shift();
const help = `Operator-only maintenance; no credentials or case data in command arguments.
Read docs/retention-and-cleanup-runbook.md first. Production activation is separate.

  node --env-file=.env.local scripts/privacy-maintenance.mjs plan --project ${PROJECT_REF}
  node --env-file=.env.local scripts/privacy-maintenance.mjs files --project ${PROJECT_REF} --execute
  node --env-file=.env.local scripts/privacy-maintenance.mjs begin CASE_UUID --project ${PROJECT_REF} --execute
  node --env-file=.env.local scripts/privacy-maintenance.mjs erase CASE_UUID --project ${PROJECT_REF} --execute
  node --env-file=.env.local scripts/privacy-maintenance.mjs finish CASE_UUID --project ${PROJECT_REF} --execute

The default plan is read-only. Mutations require --execute, activated server
policy and, for account operations, a reviewed private case. No scheduler starts.`;

try {
  if (!command || command === '--help') { console.log(help); }
  else {
    if (!['plan', 'files', 'begin', 'erase', 'finish'].includes(command)) throw new PrivacyMaintenanceError('Unknown maintenance command');
    const caseId = ['begin', 'erase', 'finish'].includes(command) ? validId(args.shift()) : null;
    const projectIndex = args.indexOf('--project');
    if (projectIndex < 0 || args[projectIndex + 1] !== PROJECT_REF) throw new PrivacyMaintenanceError('Specify the exact intended project');
    args.splice(projectIndex, 2);
    const execute = args.length === 1 && args[0] === '--execute';
    if (args.length && !execute) throw new PrivacyMaintenanceError('Unexpected maintenance arguments');
    if (command !== 'plan' && !execute) throw new PrivacyMaintenanceError('Mutations require an explicit --execute command');
    if (command === 'plan' && execute) throw new PrivacyMaintenanceError('Plan mode is read-only');
    await verifyMigrationFiles();
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    if (url !== `https://${PROJECT_REF}.supabase.co`) throw new PrivacyMaintenanceError('The server environment points to a different project');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!key || key.startsWith('your-')) throw new PrivacyMaintenanceError('The private server service key is missing');
    const client = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) },
    });
    let directory, result;
    if (caseId) {
      directory = join(CASE_ROOT, caseId);
      const record = JSON.parse(await readFile(join(directory, 'case.json'), 'utf8'));
      if (record.case_id !== caseId) throw new PrivacyMaintenanceError('Case directory and record do not match');
      result = command === 'begin' ? await beginErasure(client, record)
        : command === 'erase' ? await redactAndClean(client, record) : await finishErasure(client, record);
    } else {
      directory = join(REPO_ROOT, 'audit-artifacts/r9/maintenance', randomUUID());
      result = command === 'plan' ? await privacyRpc(client, 'preview_file_cleanup', { target_limit: 20 })
        : await runFileCleanup(client, { stage: true });
    }
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const report = join(directory, `${command}-${Date.now()}-${randomUUID()}.json`);
    await writeFile(report, JSON.stringify({ command, recorded_at: new Date().toISOString(), result }, null, 2) + '\n',
      { flag: 'wx', mode: 0o600 });
    console.log(`Private maintenance result saved: ${report}`);
    console.log('Review the recorded state; a successful command alone is not a completed privacy response.');
  }
} catch (error) {
  // Do not expose raw SDK/database diagnostics, URLs with tokens or credentials.
  const safe = error instanceof SyntaxError ? 'The private case record is not valid JSON.'
    : error instanceof PrivacyMaintenanceError ? error.message
    : 'Maintenance stopped. Preserve the private case, check prerequisites and retry safely.';
  console.error(safe);
  process.exitCode = 1;
}
