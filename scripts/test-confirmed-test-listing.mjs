import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { REPO_ROOT, REVIEWED_SCHEMA, verifyMigrationFiles } from './lib/data-request.mjs';

// The additional owner decision has its own narrow database test. It does not
// repeat the already-passed seed/public-page scenarios or touch hosted data.
await verifyMigrationFiles();
const workdir = resolve(process.argv[2] ?? 'audit-artifacts/r8/checkpoint1/isolated');
const project = 'myrealhub-r8-inbox-20261210';
const config = await readFile(join(workdir, 'supabase/config.toml'), 'utf8');
assert.ok(config.includes(`project_id = "${project}"`));
assert.match(config, /\[db\.seed\][^\[]*enabled = false/);
const cli = process.platform === 'win32' ? join(process.env.USERPROFILE, 'scoop/shims/supabase.exe') : 'supabase';
const status = JSON.parse(execFileSync(cli, ['status', '--workdir', workdir, '--output', 'json'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
assert.equal(status.API_URL, 'http://127.0.0.1:55821');
assert.equal(new URL(status.DB_URL).hostname, '127.0.0.1');
assert.equal(new URL(status.DB_URL).port, '55822');
const docker = process.platform === 'win32' ? join(process.env.LOCALAPPDATA, 'Programs/DockerDesktop/resources/bin/docker.exe') : 'docker';
const sql = statement => execFileSync(docker, ['exec', '-i', 'supabase_db_' + project, 'psql',
  '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres', '-At', '-f', '-'],
{ input: statement, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const q = value => "'" + String(value).replaceAll("'", "''") + "'";
const beforeSchema = Number(sql('select count(*) from supabase_migrations.schema_migrations;'));
assert.ok([59, 60, 61].includes(beforeSchema)); assert.equal(REVIEWED_SCHEMA.count, 61);
const tables = ['auth.users', 'public.profiles', 'public.provider_profiles', 'public.contact_requests',
  'public.contact_request_messages', 'app_private.inquiry_email_jobs', 'app_private.abuse_quota_operations'];
for (const table of [...tables, 'storage.objects', 'app_private.privacy_cases', 'app_private.privacy_file_jobs']) {
  assert.equal(sql(`select count(*) from ${table};`), '0', 'Empty disposable table: ' + table);
}
assert.equal(sql('select count(*) from cron.job where active;'), '0');
assert.equal(sql('select enabled from app_private.inquiry_email_dispatch_control;'), 'f');
assert.equal(sql('select enabled or account_erasure_enabled from app_private.privacy_retention_policy;'), 'f');
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
const anon = createClient(status.API_URL, status.ANON_KEY, options);
const targetId = '49aa0fb4-c28b-4667-bc31-024639593d4e';
const ownerId = '54203100-9561-4c89-a72a-488f208a043a';
const controlId = randomUUID(), request = randomUUID(), actors = [], checks = [];
const pass = label => { checks.push(label); console.log('PASS ' + label); };
async function actor(role, id = randomUUID()) {
  const email = `r9-c5-${randomUUID()}@example.invalid`, password = randomBytes(32).toString('hex');
  const created = await service.auth.admin.createUser({ id, email, password, email_confirm: true,
    user_metadata: { role, full_name: 'Synthetic confirmed-listing fixture' } });
  assert.equal(created.error, null); actors.push(created.data.user.id); assert.equal(created.data.user.id, id);
  const client = createClient(status.API_URL, status.ANON_KEY, options);
  assert.equal((await client.auth.signInWithPassword({ email, password })).error, null);
  return { id, email, password, client };
}
const migrationName = '20261211040000_quarantine_owner_confirmed_test_listing.sql';
const migration = await readFile(join(REPO_ROOT, 'supabase/migrations', migrationName), 'utf8');
const dml = migration.slice(migration.indexOf('-- Hide the confirmed test listing')).replace(/commit;\s*$/, '');
try {
  const owner = await actor('provider', ownerId), control = await actor('provider');
  const transferred = await actor('provider'), customer = await actor('user');
  sql(`begin;
    ${beforeSchema >= 60 ? 'alter table public.provider_profiles disable trigger provider_owner_confirmed_test_publication_guard;' : ''}
    insert into public.provider_profiles(id,user_id,business_name,slug,status) values
    (${q(targetId)},${q(owner.id)},'Owner-confirmed test fixture','r9-owner-test','active'),
    (${q(controlId)},${q(control.id)},'Northline Realty Group','r9-owner-control','active');
    ${beforeSchema >= 60 ? 'alter table public.provider_profiles enable trigger provider_owner_confirmed_test_publication_guard;' : ''}
    insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message,email_delivery_status)
    values(${q(request)},${q(targetId)},${q(customer.id)},'Customer fixture',${q(customer.email)},'Preserve owner test history','OWNER_HISTORY_MUST_REMAIN','pending');
    insert into app_private.inquiry_email_jobs(contact_request_id,notification_kind,provider_user_id,recipient_email,message_snapshot,state)
    values(${q(request)},'inbox_alert',${q(owner.id)},${q(owner.email)},'{"message":"OWNER_PENDING_FIXTURE"}','ready');
    commit;`);
  const identityFingerprint = () => sql(`select md5(to_jsonb(u)::text||to_jsonb(p)::text)
    from auth.users u join public.profiles p on p.id=u.id where u.id=${q(owner.id)};`);
  const beforeIdentity = identityFingerprint();
  const controlFingerprint = () => sql(`select md5(to_jsonb(p)::text) from public.provider_profiles p where id=${q(controlId)};`);
  const beforeControl = controlFingerprint();
  if (beforeSchema === 59) {
    await copyFile(join(REPO_ROOT, 'supabase/migrations', migrationName), join(workdir, 'supabase/migrations', migrationName));
    execFileSync(cli, ['migration', 'up', '--local', '--workdir', workdir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } else sql('begin;\n' + dml + '\ncommit;');
  assert.equal(Number(sql('select count(*) from supabase_migrations.schema_migrations;')), Math.max(60, beforeSchema));
  assert.equal(identityFingerprint(), beforeIdentity);
  assert.equal(controlFingerprint(), beforeControl);
  assert.equal(sql(`select status='inactive' and not accept_new_inquiries and not new_message_email_enabled from public.provider_profiles where id=${q(targetId)};`), 't');
  const publicRows = await anon.from('provider_profiles').select('id'); assert.equal(publicRows.error, null);
  assert.deepEqual(publicRows.data.map(p => p.id), [controlId]);
  pass('only the exact confirmed test listing is hidden; the real owner Auth/profile and same-name control are unchanged');

  assert.equal((await owner.client.auth.signInWithPassword({ email: owner.email, password: owner.password })).error, null);
  for (const [client, mode] of [[owner.client, 'provider'], [customer.client, 'consumer']]) {
    const history = await client.rpc('get_my_inbox_thread', { target_mode: mode, target_conversation_id: request });
    assert.equal(history.error, null); assert.ok(JSON.stringify(history.data).includes('OWNER_HISTORY_MUST_REMAIN'));
  }
  assert.equal(sql(`select status='archived' and email_delivery_status='not_requested' from public.contact_requests where id=${q(request)};`), 't');
  assert.equal(sql(`select state='cancelled' and message_snapshot->>'message'='OWNER_PENDING_FIXTURE' from app_private.inquiry_email_jobs where contact_request_id=${q(request)};`), 't');
  assert.equal(sql(`select count(*) from public.contact_request_messages where contact_request_id=${q(request)};`), '1');
  pass('the owner still logs in and both participants retain their thread; unsent work is cancelled without email or history deletion');

  assert.throws(() => sql(`update public.provider_profiles set status='active' where id=${q(targetId)};`), /example_listing_cannot_be_published/);
  assert.throws(() => sql(`begin;update public.provider_profiles set user_id=${q(transferred.id)} where id=${q(targetId)};\n${dml}\nrollback;`), /test_listing_owner_changed_requires_review/);
  assert.equal(sql(`select user_id from public.provider_profiles where id=${q(targetId)};`), ownerId);
  assert.equal(sql("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname='guard_owner_confirmed_test_publication' and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE'));"), '0');
  pass('accidental republication is blocked and an unexpected ownership change aborts safely; no client helper access');
} finally {
  sql(`delete from public.provider_profiles where id in (${q(targetId)},${q(controlId)});`);
  if (actors.length) {
    sql(`delete from app_private.abuse_quota_operations where namespace_subject in (${actors.map(q).join(',')});`);
    for (const id of actors) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  }
  for (const table of tables) assert.equal(sql(`select count(*) from ${table};`), '0', 'Fixture cleanup: ' + table);
}
const directory = join(REPO_ROOT, 'audit-artifacts/r9/checkpoint5');
await mkdir(directory, { recursive: true });
await writeFile(join(directory, 'owner-confirmed-test-listing.json'), JSON.stringify({
  checkpoint: 'R9 checkpoint 5 owner decision', date: '2026-12-11', project, schema: Math.max(60, beforeSchema),
  checks, passed: checks.length, fixturesRemaining: 0, productionWrites: false, emailsSent: false,
}, null, 2) + '\n');
console.log('PASS 3 owner-confirmed test-listing scenarios; all synthetic records removed; no hosted writes or emails');
