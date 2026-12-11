import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Read-only metadata validation, reusing R8's isolated-reference release method.
// This command never connects to a service, applies SQL or activates cleanup.
const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const input = args.shift();
assert.ok(input, 'Pass the R9 catalog-only query output');
const before = args.includes('--before'), isolated = args.includes('--isolated');
const paused = args.includes('--delivery-paused');
function option(flag) {
  const index = args.indexOf(flag);
  if (index < 0) return null;
  assert.ok(args[index + 1] && !args[index + 1].startsWith('--'), 'Pass a file after ' + flag);
  return args[index + 1];
}
function metadata(path, key = 'metadata') {
  const text = readFileSync(path, 'utf8');
  const parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  return parsed.rows?.[0]?.[key] ?? parsed[key] ?? parsed;
}
const sourceFiles = readdirSync(join(root, 'supabase/migrations')).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort();
assert.equal(sourceFiles.length, 60, 'Review a changed migration boundary first');
const history = sourceFiles.map(name => ({ version: name.slice(0, 14), name: name.slice(15, -4) }));
const migrations = sourceFiles.filter(name => name.startsWith('20261211'))
  .map(name => readFileSync(join(root, 'supabase/migrations', name), 'utf8')).join('\n');
const wantedFunctions = [...migrations.matchAll(/create\s+(?:or replace\s+)?function\s+(\w+)\.(\w+)\s*\(/gi)]
  .map(match => match[1] + '.' + match[2]).sort();
const wantedTriggers = [...migrations.matchAll(/create\s+trigger\s+(\w+)/gi)].map(match => match[1]).sort();
const wantedTables = [...migrations.matchAll(/create\s+table\s+(\w+)\.(\w+)/gi)].map(match => match[1] + '.' + match[2]).sort();
const meta = metadata(input);
assert.deepEqual(meta.history, history.slice(0, before ? 56 : 60), 'Migration history differs from the reviewed source');
assert.ok(Object.values(meta.dependencies).every(value => value === true), 'A required existing contract is missing');
assert.deepEqual(Object.keys(meta.dependencies).sort(), ['account_guard', 'inbox_thread', 'quota_guard', 'sha256'].sort());
assert.deepEqual(meta.functions.map(fn => fn.schema + '.' + fn.name).sort(), before ? [] : wantedFunctions, 'Missing, unexpected or overloaded R9 function');
for (const fn of meta.functions) {
  assert.equal(fn.owner, 'postgres', fn.name + ' owner');
  assert.equal(fn.anonymous_execute, false, fn.name + ' anonymous execution');
  assert.equal(fn.authenticated_execute, fn.name === 'confirm_image_upload_signing', fn.name + ' user execution');
  assert.equal(fn.service_execute, fn.schema === 'public' && fn.name !== 'confirm_image_upload_signing', fn.name + ' service execution');
  assert.ok(fn.config.includes('search_path=""'), fn.name + ' empty search path');
  assert.match(fn.definition_hash, /^[0-9a-f]{32}$/, fn.name + ' definition digest');
}
assert.deepEqual(meta.tables.map(table => table.schema + '.' + table.name).sort(), before ? [] : wantedTables, 'Unexpected R9 table set');
for (const table of meta.tables) {
  assert.equal(table.owner, 'postgres', table.name + ' owner');
  assert.equal(table.client_table_privileges, false, table.name + ' client table access');
}
assert.deepEqual(meta.triggers.map(trigger => trigger.name).sort(), before ? [] : wantedTriggers, 'Missing or unexpected R9 guard');
for (const trigger of meta.triggers) assert.equal(trigger.enabled, 'O', trigger.name + ' enabled');
assert.deepEqual(meta.columns.map(c => c.table + '.' + c.name).sort(), before ? ['provider_profiles.user_id']
  : ['image_upload_reservations.last_signed_at', 'provider_profiles.privacy_closed_at', 'provider_profiles.user_id'], 'R9 ownership/upload columns');
assert.equal(meta.columns.find(c => c.name === 'user_id').not_null, before, 'Provider ownership nullability');
assert.deepEqual(meta.provider_constraints.map(c => c.name).sort(), before ? ['provider_profiles_user_id_fkey']
  : ['provider_profiles_closed_owner_check', 'provider_profiles_user_id_fkey'], 'Provider ownership constraints');
assert.deepEqual(Object.keys(meta.runtime).sort(), ['delivery_enabled', 'delivery_schedule_active', 'quota_cleanup_active'].sort());
for (const value of Object.values(meta.runtime)) assert.equal(typeof value, 'boolean', 'Missing operations flag');
if (isolated) assert.ok(Object.values(meta.runtime).every(value => value === false), 'Isolated operations must be disabled');

if (!before) {
  const referencePath = option('--reference');
  assert.ok(isolated || referencePath, 'A hosted post-check needs the isolated reference');
  if (referencePath) {
    const reference = metadata(referencePath);
    assert.equal(reference.history.length, 60, 'Reference must be schema 60');
    for (const key of ['functions', 'tables', 'triggers', 'columns', 'provider_constraints']) {
      assert.deepEqual(meta[key], reference[key], 'Hosted ' + key + ' differ from the tested isolated contract');
    }
  }
  const policyPath = option('--policy');
  assert.ok(policyPath, 'Post-check requires the separate read-only policy-state query');
  const policy = metadata(policyPath, 'policy_state');
  assert.equal(policy.enabled, false, 'Routine cleanup must stay off during installation');
  assert.equal(policy.account_erasure_enabled, false, 'Account erasure must stay off during installation');
  assert.equal(policy.orphan_grace_seconds, 86400, 'Reviewed unused-file default');
  assert.equal(policy.feedback_grace_seconds, 7776000, 'Reviewed feedback-file default');
  assert.equal(policy.review_recorded, false, 'Installation must not invent a review approval');
  const baselinePath = option('--baseline');
  assert.ok(isolated || baselinePath, 'Hosted post-check needs the recorded before-state');
  if (baselinePath) {
    const baseline = metadata(baselinePath);
    const expected = paused ? { ...baseline.runtime, delivery_enabled: false, delivery_schedule_active: false } : baseline.runtime;
    assert.deepEqual(meta.runtime, expected, 'Preserve the recorded operational state');
  }
}
console.log(JSON.stringify({ stage: before ? 'before' : 'after', schema: meta.history.length,
  functions: meta.functions.length, privateTables: meta.tables.length, guards: meta.triggers.length,
  catalogChecks: 'passed', runtime: meta.runtime, productionWrites: false }));
