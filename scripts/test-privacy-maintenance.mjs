import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { emailDigest, newCase, REPO_ROOT, REVIEWED_SCHEMA } from './lib/data-request.mjs';
import { beginErasure, finishErasure, redactAndClean, runFileCleanup } from './lib/privacy-maintenance.mjs';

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
assert.equal(sql('select count(*) from auth.users;'), '0');
assert.equal(sql('select count(*) from storage.objects;'), '0');
assert.equal(sql('select count(*) from cron.job where active;'), '0');
assert.equal(sql('select enabled from app_private.inquiry_email_dispatch_control;'), 'f');
assert.equal(sql('select count(*) from supabase_migrations.schema_migrations;'), String(REVIEWED_SCHEMA.count));
assert.equal(sql('select enabled or account_erasure_enabled from app_private.privacy_retention_policy;'), 'f');
for (const migration of ['20261211010000_add_file_retention_cleanup.sql', '20261211020000_add_support_assisted_account_erasure.sql']) {
  const source = await readFile(join(REPO_ROOT, 'supabase/migrations', migration), 'utf8');
  for (const match of source.matchAll(/create function ([a-z_.]+)\([\s\S]*?\bas \$\$([\s\S]*?)\n\$\$;/g)) {
    const [schema, name] = match[1].split('.');
    const actual = sql(`select prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=${q(schema)} and p.proname=${q(name)};`);
    assert.equal(actual.replaceAll('\r', '').trim(), match[2].replaceAll('\r', '').trim(), 'Installed final definition: ' + match[1]);
  }
}
for (const table of ['privacy_cases', 'privacy_file_jobs', 'privacy_holds', 'privacy_cleanup_events']) {
  assert.equal(sql(`select count(*) from app_private.${table};`), '0');
}
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
const service2 = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
const anonymous = createClient(status.API_URL, status.ANON_KEY, options);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aKssAAAAASUVORK5CYII=', 'base64');
const hash = createHash('sha256').update(png).digest('hex');
const actors = [], files = [], listingIds = [], feedbackIds = [];
const checks = [];
const pass = label => { checks.push(label); console.log('PASS ' + label); };
async function actor(role) {
  const email = `r9-cleanup-${randomUUID()}@example.invalid`, password = randomBytes(32).toString('hex');
  const created = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role } });
  assert.equal(created.error, null); actors.push(created.data.user.id);
  if (role === 'admin') sql(`update public.profiles set role='admin' where id=${q(created.data.user.id)};`);
  const client = createClient(status.API_URL, status.ANON_KEY, options);
  assert.equal((await client.auth.signInWithPassword({ email, password })).error, null);
  return { id: created.data.user.id, email, client };
}
async function rpc(client, name, args = {}) {
  const result = await client.rpc(name, args);
  assert.equal(result.error, null, name + ' refused: ' + result.error?.message);
  return result.data;
}
async function refused(client, name, args = {}) {
  const result = await client.rpc(name, args); assert.ok(result.error, name + ' should fail closed'); return result.error;
}
async function image(who, purpose, old = true) {
  const operation = randomUUID(), path = `${who.id}/_r7/${randomUUID()}.png`;
  const bucket = purpose === 'feedback_screenshot' ? 'feedback-screenshots' : 'provider-profile-images';
  sql(`insert into app_private.image_upload_reservations(actor_id,operation_id,purpose,bucket_id,object_path,mime_type,content_hash,declared_size,created_at,sign_until)
    values(${q(who.id)},${q(operation)},${q(purpose)},${q(bucket)},${q(path)},'image/png',${q(hash)},${png.length},
      now()-interval '120 days',now()-interval '119 days');`);
  const result = await service.storage.from(bucket).upload(path, png, { contentType: 'image/png', upsert: false, cacheControl: '0' });
  assert.equal(result.error, null); files.push({ bucket, path });
  if (old) sql(`update storage.objects set created_at=now()-interval '120 days' where bucket_id=${q(bucket)} and name=${q(path)};`);
  return { bucket, path, url: service.storage.from(bucket).getPublicUrl(path).data.publicUrl };
}
async function capability(who) {
  const operation = randomUUID();
  const reservation = await rpc(who.client, 'reserve_image_upload', {
    target_operation_id: operation, target_purpose: 'account_avatar', target_mime_type: 'image/png', target_size: png.length, target_content_hash: hash,
  });
  const minted = await service.storage.from(reservation.bucket_id).createSignedUploadUrl(reservation.object_path, { upsert: false });
  assert.equal(minted.error, null);
  assert.equal(await rpc(who.client, 'confirm_image_upload_signing', { target_operation_id: operation }), true);
  files.push({ bucket: reservation.bucket_id, path: reservation.object_path });
  return { bucket: reservation.bucket_id, path: reservation.object_path, token: minted.data.token, operation };
}
function approvedCase(who) {
  const record = { ...newCase('deletion', new Date(Date.now() - 60000).toISOString()),
    subject_id: who.id, operator_reference: 'synthetic-operator',
    verification: { verified_at: new Date().toISOString(), method: 'account-email-challenge',
      evidence_reference: 'synthetic-proof', confirmed_email_sha256: emailDigest(who.email), recipient_confirmed: true },
  };
  for (const key of Object.keys(record.review)) if (key !== 'disclosure_reasons_reference') record.review[key] = 'reviewed';
  record.deletion.checkpoint_4_ready = true;
  record.deletion.impact_acknowledgement_reference = 'synthetic-impact';
  record.deletion.approved_execution_plan_reference = 'synthetic-plan';
  return record;
}
let provider, customerCase;
try {
  const customer = await actor('user'), unrelated = await actor('user');
  provider = await actor('provider');
  const otherProvider = await actor('provider'), administrator = await actor('admin');
  const listing = randomUUID(), otherListing = randomUUID(), request = randomUUID(), otherRequest = randomUUID();
  listingIds.push(listing, otherListing);
  sql(`insert into public.provider_profiles(id,user_id,business_name,slug,status) values
    (${q(listing)},${q(provider.id)},'DEPARTING_PRIVATE_BUSINESS',${q('r9-' + listing)},'active'),
    (${q(otherListing)},${q(otherProvider.id)},'Unaffected listing',${q('r9-' + otherListing)},'active');
    insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message) values
    (${q(request)},${q(listing)},${q(customer.id)},'Synthetic Customer',${q(customer.email)},'Retain customer history','CUSTOMER_RETAINED_MESSAGE'),
    (${q(otherRequest)},${q(otherListing)},${q(unrelated.id)},'Unrelated Customer',${q(unrelated.email)},'Unrelated inquiry','UNRELATED_RETAINED_MESSAGE');
    insert into public.contact_request_messages(contact_request_id,sender_user_id,sender_name_snapshot,body)
    values(${q(request)},${q(provider.id)},'DEPARTING_PRIVATE_NAME','DEPARTING_PRIVATE_MESSAGE');
    insert into app_private.inquiry_email_jobs(contact_request_id,notification_kind,provider_user_id,recipient_email,message_snapshot,delivery_payload,state,attempt_count,first_attempt_at,last_attempt_at)
    values(${q(request)},'inbox_alert',${q(provider.id)},${q(provider.email)},'{"message":"DEPARTING_NOTIFICATION_COPY"}',
      '{"raw":"DEPARTING_PREPARED_MIME"}','sent',1,now(),now());`);
  const profile = await image(customer, 'account_avatar');
  const listingPhoto = await image(otherProvider, 'listing_image');
  const stagedPhoto = await image(otherProvider, 'listing_image');
  const messagePhoto = await image(provider, 'account_avatar');
  const legacyPhoto = await image(customer, 'account_avatar');
  const orphan = await image(customer, 'account_avatar'), orphan2 = await image(customer, 'account_avatar');
  const screenshot = await image(customer, 'feedback_screenshot');
  const activeScreenshot = await image(customer, 'feedback_screenshot');
  const shared = await image(provider, 'account_avatar');
  const feedback = randomUUID(), activeFeedback = randomUUID(); feedbackIds.push(feedback, activeFeedback);
  sql(`update public.profiles set avatar_path=${q(profile.path)},avatar_url=${q(profile.url)} where id=${q(customer.id)};
    update public.profiles set avatar_url=${q(shared.url)} where id=${q(otherProvider.id)};
    update public.provider_profiles set profile_image_path=${q(listingPhoto.path)},profile_image_url=${q(listingPhoto.url)} where id=${q(otherListing)};
    insert into public.provider_listing_changes(provider_profile_id,fields,language_ids,specialty_ids,region_ids,state)
    values(${q(otherListing)},${q(JSON.stringify({ profile_image_path: stagedPhoto.path, profile_image_url: stagedPhoto.url }))}::jsonb,'{}','{}','{}','draft');
    update public.contact_request_messages set sender_avatar_url_snapshot=${q(messagePhoto.url)} where sender_user_id=${q(provider.id)};
    update auth.users set raw_user_meta_data=raw_user_meta_data||jsonb_build_object('avatar_url',${q(legacyPhoto.url.replace('/_r7/', '%2F_r7%2F'))}) where id=${q(customer.id)};
    insert into public.platform_feedback(id,type,title,description,reporter_user_id,screenshot_path,status,updated_at) values
    (${q(feedback)},'bug','Resolved screenshot','Synthetic feedback',${q(customer.id)},${q(screenshot.path)},'resolved',now()-interval '120 days'),
    (${q(activeFeedback)},'bug','Active screenshot','Synthetic feedback',${q(customer.id)},${q(activeScreenshot.path)},'new',now()-interval '120 days');`);
  const preview = await rpc(service, 'preview_file_cleanup');
  assert.equal(preview.enabled, false);
  assert.deepEqual(new Set(preview.candidates.filter(x => !x.blocked).map(x => x.object_path)), new Set([orphan.path, orphan2.path, screenshot.path]));
  await refused(service, 'stage_file_cleanup');
  for (const client of [anonymous, customer.client, administrator.client]) await refused(client, 'preview_file_cleanup');
  pass('disabled defaults, service-only access and reference checks protect profile, listing, draft, message, Auth metadata and active feedback files');

  sql("update app_private.privacy_retention_policy set enabled=true,reviewed_at=now(),review_reference='synthetic-review';");
  assert.equal(await rpc(service, 'stage_file_cleanup'), 3);
  const screenshotJob = sql(`select id from app_private.privacy_file_jobs where object_path=${q(screenshot.path)};`);
  const hold = randomUUID();
  sql(`insert into app_private.privacy_holds(id,feedback_id,evidence_reference,review_at) values(${q(hold)},${q(feedback)},'synthetic-hold',now()+interval '1 day');`);
  assert.equal(sql(`select screenshot_path is null from public.platform_feedback where id=${q(feedback)};`), 't');
  assert.equal(sql(`select app_private.privacy_file_held('feedback-screenshots',${q(screenshot.path)});`), 't');
  assert.throws(() => sql(`update public.profiles set avatar_url=${q(orphan.url)} where id=${q(unrelated.id)};`), /image_cleanup_in_progress/);
  pass('staging detaches only due screenshots, remembers report holds and prevents reattachment during asynchronous deletion');

  const claimed = await rpc(service, 'claim_file_cleanup');
  await refused(service, 'finish_file_cleanup', { target_job_id: claimed.id, target_lease: claimed.lease, target_success: true });
  assert.equal(await rpc(service, 'finish_file_cleanup', { target_job_id: claimed.id, target_lease: claimed.lease, target_success: false }), false);
  const failingStorage = { rpc: service.rpc.bind(service), storage: { from: () => ({ remove: async () => ({ error: new Error('SYNTHETIC_PRIVATE_TRANSPORT') }) }) } };
  const failed = await runFileCleanup(failingStorage, { limit: 1 });
  assert.equal(failed.retry, 1);
  assert.equal(sql("select count(*) from app_private.privacy_file_jobs where last_error='storage_remove_failed';"), '1');
  pass('Storage failures remain queued and an acknowledgement cannot report success while object bytes still exist');

  const removed = await Promise.all([runFileCleanup(service, { limit: 1 }), runFileCleanup(service2, { limit: 1 })]);
  assert.equal(removed.reduce((n, result) => n + result.removed, 0), 2);
  assert.equal(sql("select count(*) from app_private.privacy_file_jobs where state='done';"), '2');
  for (const image of [orphan, orphan2]) assert.ok((await service.storage.from(image.bucket).download(image.path)).error);
  assert.equal(sql(`select state from app_private.privacy_file_jobs where id=${q(screenshotJob)};`), 'queued');
  sql(`update app_private.privacy_holds set released_at=now() where id=${q(hold)};`);
  assert.equal((await runFileCleanup(service)).removed, 1);
  assert.ok((await service.storage.from(screenshot.bucket).download(screenshot.path)).error);
  assert.equal((await service.storage.from(profile.bucket).download(profile.path)).error, null);
  pass('two independent workers remove separate origin files, respect holds and recover without deleting referenced images');

  const cap = await capability(provider), unusedCap = await capability(provider);
  const record = approvedCase(provider);
  await refused(service, 'begin_account_erasure', { target_case_id: record.case_id, target_subject_id: provider.id,
    target_email_digest: emailDigest(provider.email), target_operator_reference: 'synthetic-operator' });
  sql('update app_private.privacy_retention_policy set account_erasure_enabled=true;');
  const badCase = approvedCase(administrator);
  await assert.rejects(beginErasure(service, badCase));
  const held = randomUUID();
  sql(`insert into app_private.privacy_holds(id,subject_id,evidence_reference,review_at) values(${q(held)},${q(provider.id)},'case-hold',now()+interval '1 day');`);
  await assert.rejects(beginErasure(service, record));
  sql(`update app_private.privacy_holds set released_at=now() where id=${q(held)};`);
  const started = await beginErasure(service, record);
  assert.ok(Date.parse(started.not_before) > Date.now() + 2 * 3600000);
  assert.equal((await beginErasure(service, record)).id, record.case_id);
  await refused(provider.client, 'confirm_image_upload_signing', { target_operation_id: cap.operation });
  const earlyDelete = await service.auth.admin.deleteUser(provider.id); assert.ok(earlyDelete.error);
  const late = await anonymous.storage.from(cap.bucket).uploadToSignedUrl(cap.path, cap.token, png, { contentType: 'image/png' });
  assert.equal(late.error, null); // Proves that banning alone does not revoke the old capability.
  await assert.rejects(redactAndClean(service, record));
  pass('account fencing is resumable, denies administrators/holds and new signing, and enforces the real upload-drain cutoff');

  // Deterministic local clock simulation only. The real 2h15 drain is not waived
  // in production. Actual Storage tokens remain valid, testing the extra fence.
  sql(`update app_private.privacy_cases set not_before=now()-interval '1 minute' where id=${q(record.case_id)};`);
  await rpc(service, 'redact_account_for_erasure', { target_case_id: record.case_id });
  const counterpartHold = randomUUID();
  sql(`insert into app_private.privacy_holds(id,subject_id,evidence_reference,review_at) values(${q(counterpartHold)},${q(customer.id)},'counterpart-hold',now()+interval '1 day');`);
  await refused(service, 'claim_file_cleanup', { target_case_id: record.case_id });
  sql(`update app_private.privacy_holds set released_at=now() where id=${q(counterpartHold)};`);
  const redacted = await redactAndClean(service, record);
  assert.equal(redacted.state.remaining_objects, 1); // The shared photo is retained.
  assert.equal(redacted.state.auth_delete_ready, false);
  await assert.rejects(finishErasure(service, record));
  assert.equal((await service.storage.from(shared.bucket).download(shared.path)).error, null);
  assert.equal(sql(`select sender_user_id=${q(customer.id)}::uuid and message='CUSTOMER_RETAINED_MESSAGE' and status='archived'
    from public.contact_requests where id=${q(request)};`), 't');
  assert.equal(sql(`select user_id is null and business_name='Closed provider' from public.provider_profiles where id=${q(listing)};`), 't');
  assert.equal(sql("select count(*) from public.contact_request_messages where body='DEPARTING_PRIVATE_MESSAGE';"), '0');
  assert.equal(sql(`select count(*) from app_private.inquiry_email_jobs where contact_request_id=${q(request)};`), '0');
  assert.equal(sql(`select message from public.contact_requests where id=${q(otherRequest)};`), 'UNRELATED_RETAINED_MESSAGE');
  pass('redaction preserves the customer’s history and unrelated business data while a shared file blocks premature Auth deletion');

  sql(`update public.profiles set avatar_url=null where id=${q(otherProvider.id)};`);
  const resumed = await redactAndClean(service, record);
  assert.equal(resumed.state.remaining_objects, 0); assert.equal(resumed.state.auth_delete_ready, true);
  assert.equal((await finishErasure(service, record)).complete, true);
  assert.equal((await finishErasure(service, record)).replayed, true);
  assert.equal(sql(`select count(*) from auth.users where id=${q(provider.id)};`), '0');
  assert.equal(sql(`select count(*) from public.contact_requests where id=${q(request)};`), '1');
  const thread = await rpc(customer.client, 'get_my_inbox_thread', { target_mode: 'consumer', target_conversation_id: request });
  assert.ok(thread); // R8 is reused, not rewritten or rerun in full.
  for (const signed of [cap, unusedCap]) {
    const resurrection = await anonymous.storage.from(signed.bucket).uploadToSignedUrl(signed.path, signed.token, png, { contentType: 'image/png' });
    assert.ok(resurrection.error);
    assert.ok((await service.storage.from(signed.bucket).download(signed.path)).error);
  }
  pass('resumed cleanup confirms physical removal and Auth closure, retains readable history, and refuses even still-valid old upload tokens');

  customerCase = approvedCase(customer);
  await beginErasure(service, customerCase);
  sql(`update app_private.privacy_cases set not_before=now()-interval '1 minute' where id=${q(customerCase.case_id)};`);
  await redactAndClean(service, customerCase);
  await finishErasure(service, customerCase);
  assert.equal(sql(`select sender_user_id is null and sender_email<>${q(customer.email)} and message='[Removed at account holder''s request]'
    from public.contact_requests where id=${q(request)};`), 't');
  assert.equal(sql(`select count(*) from public.platform_feedback where reporter_user_id=${q(customer.id)};`), '0');
  pass('customer closure removes authored content, sender snapshots, feedback and files without cascading the retained conversation');
} finally {
  // Exact synthetic fixtures only. Actual file bytes are always removed by API.
  for (const file of files) {
    const removed = await service.storage.from(file.bucket).remove([file.path]);
    assert.equal(removed.error, null);
  }
  if (actors.length) {
    const actorList = actors.map(q).join(',');
    sql(`begin;
      delete from app_private.privacy_cleanup_events where case_id in(select id from app_private.privacy_cases where subject_id in (${actorList}))
        or job_id in(select id from app_private.privacy_file_jobs where split_part(object_path,'/',1) in (${actorList}));
      delete from app_private.privacy_file_jobs where split_part(object_path,'/',1) in (${actorList})
        or case_id in(select id from app_private.privacy_cases where subject_id in (${actorList}));
      delete from app_private.privacy_holds where subject_id in (${actorList})
        or feedback_id in (${feedbackIds.length ? feedbackIds.map(q).join(',') : 'null'});
      delete from app_private.privacy_cases where subject_id in (${actorList});
      delete from app_private.abuse_quota_operations where namespace_subject in (${actorList});
      delete from public.platform_feedback where reporter_user_id in (${actorList}) or id in (${feedbackIds.length ? feedbackIds.map(q).join(',') : 'null'});
      delete from public.provider_profiles where id in (${listingIds.length ? listingIds.map(q).join(',') : 'null'});
      delete from auth.users where id in (${actorList});
      update app_private.privacy_retention_policy set enabled=false,account_erasure_enabled=false,reviewed_at=null,review_reference=null;
    commit;`);
  }
  for (const table of ['auth.users', 'public.profiles', 'public.provider_profiles', 'public.contact_requests',
    'public.contact_request_messages', 'public.platform_feedback', 'storage.objects', 'app_private.image_upload_reservations',
    'app_private.privacy_cases', 'app_private.privacy_file_jobs', 'app_private.privacy_holds', 'app_private.privacy_cleanup_events']) {
    assert.equal(sql(`select count(*) from ${table};`), '0', 'Fixture cleanup: ' + table);
  }
}
const directory = join(REPO_ROOT, 'audit-artifacts/r9/checkpoint4');
await mkdir(directory, { recursive: true });
await writeFile(join(directory, 'isolated-maintenance-verification.json'), JSON.stringify({
  checkpoint: 'R9 checkpoint 4', date: '2026-12-10', schema: REVIEWED_SCHEMA, project,
  checks, passed: checks.length, fixtureCleanup: 'database fixtures and actual Storage bytes removed',
  clockSimulation: 'Only the synthetic case deadline was advanced; unexpired tokens were explicitly tested against persistent fences',
  productionRequests: false, emailsSent: false, cleanupEnabledAtEnd: false, previousSuitesRepeated: false,
}, null, 2) + '\n');
console.log(`PASS ${checks.length} R9 physical cleanup and account-erasure scenarios; no production requests or emails`);
