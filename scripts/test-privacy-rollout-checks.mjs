import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { REPO_ROOT } from './lib/data-request.mjs';

// Catalog-only negative cases; no service access, SQL, real data or old suites.
const directory = join(REPO_ROOT, 'audit-artifacts/r9/checkpoint6');
const fixtureDirectory = join(directory, 'guard-fixtures');
await mkdir(fixtureDirectory, { recursive: true });
const reference = join(directory, 'isolated-catalog.json');
const policyReference = join(directory, 'isolated-policy-state.json');
const original = JSON.parse(await readFile(reference, 'utf8'));
const originalPolicy = JSON.parse(await readFile(policyReference, 'utf8'));
const cases = [
  ['changed-history', data => { data.metadata.history[0].version = '20000101000000'; }],
  ['anonymous-execution', data => { data.metadata.functions[0].anonymous_execute = true; }],
  ['client-private-helper', data => { data.metadata.functions.find(fn => fn.schema === 'app_private').authenticated_execute = true; }],
  ['changed-function', data => { data.metadata.functions[0].definition_hash = '0'.repeat(32); }],
  ['disabled-guard', data => { data.metadata.triggers[0].enabled = 'D'; }],
  ['client-private-table', data => { data.metadata.tables[0].client_table_privileges = true; }],
  ['changed-owner-constraint', data => { data.metadata.provider_constraints[0].definition = 'CHECK (true)'; }],
  ['unreviewed-cleanup-enabled', (_data, policy) => { policy.policy_state.enabled = true; }],
];
const passed = [];
for (const [name, mutate] of cases) {
  const data = structuredClone(original), policy = structuredClone(originalPolicy);
  mutate(data, policy);
  const input = join(fixtureDirectory, name + '.json'), policyPath = join(fixtureDirectory, name + '-policy.json');
  await writeFile(input, JSON.stringify(data) + '\n');
  await writeFile(policyPath, JSON.stringify(policy) + '\n');
  assert.throws(() => execFileSync(process.execPath, [join(REPO_ROOT, 'scripts/check-privacy-rollout.mjs'), input,
    '--isolated', '--reference', reference, '--policy', policyPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
  error => String(error.stderr).includes('AssertionError'), 'Reject unsafe catalog: ' + name);
  passed.push(name); console.log('PASS reject ' + name);
}
await writeFile(join(directory, 'rollout-guard-checks.json'), JSON.stringify({
  checkpoint: 'R9 checkpoint 6', date: '2026-12-11', passed: passed.length, cases: passed,
  scope: 'Synthetic metadata copies only; no database/service writes or R1–R8 tests',
}, null, 2) + '\n');
