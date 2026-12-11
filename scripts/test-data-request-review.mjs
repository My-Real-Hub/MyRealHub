import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { buildReviewSql, emailDigest, newCase, REPO_ROOT, REVIEWED_SCHEMA } from './lib/data-request.mjs';

// New R9 read-only query contracts, not a repeat of R8's inbox suites.
// Hard guards allow only the existing disposable, seed-disabled local stack.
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
const docker = process.platform === 'win32'
  ? join(process.env.LOCALAPPDATA, 'Programs/DockerDesktop/resources/bin/docker.exe') : 'docker';
function sql(statement) {
  return execFileSync(docker, ['exec', '-i', 'supabase_db_' + project, 'psql',
    '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres', '-At', '-f', '-'],
  { input: statement, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 60 * 1024 * 1024 }).trim();
}
const q = value => "'" + String(value).replaceAll("'", "''") + "'";
assert.equal(sql('select count(*) from auth.users;'), '0');
assert.equal(sql('select count(*) from cron.job where active;'), '0');
assert.equal(sql('select enabled from app_private.inquiry_email_dispatch_control;'), 'f');
assert.equal(sql('select count(*) from supabase_migrations.schema_migrations;'), String(REVIEWED_SCHEMA.count));
const tables = [
  'auth.users', 'public.profiles', 'public.provider_profiles', 'public.contact_requests',
  'public.contact_request_messages', 'public.platform_feedback', 'public.provider_ratings',
  'public.provider_listing_changes', 'public.provider_notification_preferences',
  'public.saved_providers', 'storage.objects', 'app_private.image_upload_reservations',
  'app_private.inquiry_email_jobs', 'app_private.inquiry_email_attempts',
  'app_private.conversation_write_receipts', 'app_private.feedback_submission_receipts',
  'app_private.abuse_quota_operations',
];
for (const table of tables) assert.equal(sql(`select count(*) from ${table};`), '0', 'Empty fixture table: ' + table);
const ids = Object.fromEntries(['customer', 'provider', 'other', 'otherProvider', 'administrator', 'orphan', 'unconfirmed',
  'listing', 'otherListing', 'request', 'otherRequest', 'feedback', 'otherFeedback', 'job', 'attempt', 'object', 'otherObject', 'operation']
  .map(key => [key, randomUUID()]));
const actors = ['customer', 'provider', 'other', 'otherProvider', 'administrator', 'orphan', 'unconfirmed'];
const emails = Object.fromEntries(actors.map(key => [key, `r9-${key}-${ids[key]}@example.invalid`]));
const actorIds = actors.map(key => q(ids[key]) + '::uuid').join(',');
const tokenSentinel = 'DO_NOT_RELEASE_AUTH_TOKEN';
const preparedSentinel = 'DO_NOT_RELEASE_RAW_MIME_OR_TRANSPORT';
const unrelated = 'UNRELATED_PRIVATE_SENTINEL';
const fixturePath = ids.customer + '/r9-review-only.png';
const checks = [];
const pass = label => { checks.push(label); console.log('PASS ' + label); };
function recordFor(actor) {
  return {
    ...newCase('both', new Date(Date.now() - 60000).toISOString()),
    subject_id: ids[actor], operator_reference: 'synthetic-operator',
    verification: { method: 'account-email-challenge', evidence_reference: 'synthetic-proof',
      verified_at: new Date().toISOString(), recipient_confirmed: true,
      confirmed_email_sha256: emailDigest(emails[actor]) },
  };
}
async function review(actor, mode = 'review', bounds) {
  return JSON.parse(sql(await buildReviewSql(recordFor(actor), mode, bounds)));
}
async function denied(statement, pattern) {
  try { sql(statement); } catch (error) {
    assert.match(String(error.stderr), pattern);
    return;
  }
  assert.fail('Expected the operator query to fail closed');
}
const fingerprints = () => tables.map(table => sql(
  `select md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by to_jsonb(t)::text), '')) from ${table} t;`));
let fixturesCommitted = false;

try {
  sql(`begin;
    insert into auth.users(id,email,email_confirmed_at,encrypted_password,confirmation_token,recovery_token,raw_user_meta_data) values
    ${actors.map(key => `(${q(ids[key])},${q(emails[key])},${key === 'unconfirmed' ? 'null' : 'now()'},
      ${q(tokenSentinel)},${q(tokenSentinel + '-' + key)},${q(tokenSentinel + '-' + key)},
      ${q(JSON.stringify({ full_name: 'Synthetic ' + key, role: key.includes('Provider') || key === 'provider' ? 'provider' : 'user',
        custom_private: tokenSentinel }))}::jsonb)`).join(',')};
    update public.profiles set role='admin' where id=${q(ids.administrator)};
    delete from public.profiles where id=${q(ids.orphan)};
    insert into public.provider_profiles(id,user_id,business_name,slug,status) values
      (${q(ids.listing)},${q(ids.provider)},'R9 synthetic listing',${q('r9-' + ids.listing)},'active'),
      (${q(ids.otherListing)},${q(ids.otherProvider)},${q(unrelated)},${q('r9-' + ids.otherListing)},'active');
    insert into public.provider_listing_changes(provider_profile_id,fields,language_ids,specialty_ids,region_ids,state)
      values(${q(ids.listing)},'{"bio":"Synthetic pending edit"}','{}','{}','{}','draft');
    insert into public.provider_notification_preferences(provider_profile_id,notification_email)
      values(${q(ids.listing)},${q(emails.provider)}) on conflict(provider_profile_id)
      do update set notification_email=excluded.notification_email;
    insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message) values
      (${q(ids.request)},${q(ids.listing)},${q(ids.customer)},'Synthetic Customer',${q(emails.customer)},'R9 access test','Synthetic request'),
      (${q(ids.otherRequest)},${q(ids.otherListing)},${q(ids.other)},${q(unrelated)},${q(emails.other)},'Unrelated request',${q(unrelated)});
    insert into public.contact_request_messages(contact_request_id,sender_user_id,sender_name_snapshot,body)
      values(${q(ids.request)},${q(ids.provider)},'Synthetic Provider','Shared context requires review');
    insert into public.platform_feedback(id,type,title,description,reporter_user_id,current_page_url,internal_notes,reviewed_by)
      values(${q(ids.feedback)},'bug','Synthetic feedback','Synthetic personal feedback',${q(ids.customer)},null,'REVIEW_INTERNAL_NOTE',${q(ids.administrator)}),
      (${q(ids.otherFeedback)},'bug',${q(unrelated)},${q(unrelated)},${q(ids.other)},null,${q(unrelated)},null);
    insert into public.saved_providers(user_id,provider_profile_id) values(${q(ids.customer)},${q(ids.listing)});
    insert into public.provider_ratings(provider_profile_id,rater_user_id,rating,review)
      values(${q(ids.listing)},${q(ids.customer)},5,'Synthetic review');
    insert into app_private.inquiry_email_jobs(id,contact_request_id,notification_kind,provider_user_id,recipient_email,message_snapshot,delivery_payload)
      values(${q(ids.job)},${q(ids.request)},'inbox_alert',${q(ids.provider)},${q(emails.provider)},
        '{"sender_name":"Synthetic Customer","message":"Synthetic request"}',
        ${q(JSON.stringify({ raw: preparedSentinel, transport: preparedSentinel }))}::jsonb);
    insert into app_private.inquiry_email_attempts(id,job_id,attempt_number,lease_token,outcome)
      values(${q(ids.attempt)},${q(ids.job)},1,${q(randomUUID())},'started');
    insert into app_private.image_upload_reservations(actor_id,operation_id,purpose,bucket_id,object_path,mime_type,content_hash,declared_size)
      values(${q(ids.customer)},${q(randomUUID())},'feedback_screenshot','feedback-screenshots',${q(fixturePath)},'image/png',repeat('a',64),123);
    -- Local metadata-only fixtures: no object bytes or signed tokens are created.
    insert into storage.objects(id,bucket_id,name,owner_id,metadata) values
      (${q(ids.object)},'feedback-screenshots',${q(fixturePath)},${q(ids.customer)},'{"mimetype":"image/png","size":123}'),
      (${q(ids.otherObject)},'feedback-screenshots',${q(ids.other + '/unrelated.png')},${q(ids.other)},'{"mimetype":"image/png","size":123}');
    insert into app_private.conversation_write_receipts(actor_id,operation_id,contact_request_id,fingerprint,receipt)
      values(${q(ids.customer)},${q(randomUUID())},${q(ids.request)},repeat('b',64),'{}');
    insert into app_private.feedback_submission_receipts(actor_id,operation_id,feedback_id,fingerprint)
      values(${q(ids.customer)},${q(randomUUID())},${q(ids.feedback)},repeat('c',64));
    insert into app_private.abuse_quota_operations(id,action,namespace_subject,operation_id,fingerprint,cost_units,admitted_at)
      values(${q(ids.operation)},'feedback_submit',${q(ids.customer)},${q(randomUUID())},repeat('d',64),1,now());
  commit;`);
  fixturesCommitted = true;
  const before = fingerprints();
  const plan = await review('customer', 'plan');
  assert.equal(plan.review_records, null);
  assert.equal(plan.confirmed_account_email_sha256, emailDigest(emails.customer));
  assert.ok(!JSON.stringify(plan).includes('Synthetic Customer'));
  assert.ok(!JSON.stringify(plan).includes(emails.customer));
  assert.ok(plan.scope_counts.storage_candidates_requires_review === 1);
  pass('plan returns scope and deletion flags without names, email addresses or message bodies');

  const customer = await review('customer');
  const packet = JSON.stringify(customer);
  assert.equal(customer.review_records.account[0].id, ids.customer);
  assert.equal(customer.review_records.conversations_requires_review.length, 1);
  assert.equal(customer.review_records.feedback_requires_review[0].internal_notes, 'REVIEW_INTERNAL_NOTE');
  assert.equal(customer.review_records.upload_reservations[0].object_path, fixturePath);
  assert.equal(customer.review_records.storage_candidates_requires_review[0].bucket_id, 'feedback-screenshots');
  assert.equal(customer.review_records.quota_activity_summary[0].operations, 1);
  assert.ok(!packet.includes(unrelated));
  assert.ok(!packet.includes(emails.other));
  assert.ok(!packet.includes(tokenSentinel));
  assert.ok(!packet.includes(preparedSentinel));
  assert.ok(!packet.includes('lease_token'));
  assert.ok(!packet.includes('fingerprint'));
  assert.equal(customer.additional_review.prepared_email_copies, 1);
  assert.equal(customer.release_status, 'operator_review_required_not_customer_ready');
  assert.ok(customer.additional_review.unreviewed_auth_metadata_keys.includes('custom_private'));
  pass('customer review scopes linked records, labels internal context and excludes unrelated data and secrets');

  const provider = await review('provider');
  assert.equal(provider.deletion_impact.provider_history_requests, 1);
  assert.equal(provider.deletion_impact.history_preserved_by_closure, true);
  assert.equal(provider.deletion_impact.other_customers_affected, 1);
  assert.equal(provider.deletion_impact.execution_ready, false);
  assert.equal(provider.review_records.listing_changes[0].fields.bio, 'Synthetic pending edit');
  assert.equal(provider.review_records.notification_preferences[0].notification_email, emails.provider);
  assert.ok(!JSON.stringify(provider).includes(unrelated));
  assert.equal(customer.deletion_impact.customer_snapshots_survive_auth_delete, true);
  pass('provider cascades, shared customer history, private preferences and pending listing changes are visible to the operator');

  const administrator = await review('administrator');
  assert.equal(administrator.deletion_impact.administrator, true);
  assert.equal(administrator.review_records.feedback_requires_review.length, 1);
  assert.equal((await review('orphan')).deletion_impact.profile_missing, true);
  pass('administrator authorship and missing-profile subjects receive explicit review flags');

  const rowBlocked = await review('customer', 'review', { maxRows: 1 });
  const byteBlocked = await review('customer', 'review', { maxBytes: 1024 });
  for (const result of [rowBlocked, byteBlocked]) {
    assert.equal(result.limit_exceeded, true);
    assert.equal(result.review_records, null);
    assert.equal(result.row_count, customer.row_count);
  }
  pass('oversize results are blocked with complete counts instead of silently truncated exports');

  const wrongRecipient = recordFor('customer');
  wrongRecipient.verification.confirmed_email_sha256 = emailDigest(emails.other);
  await denied(await buildReviewSql(wrongRecipient, 'review'), /verified_recipient_changed_or_unconfirmed/);
  await denied(await buildReviewSql(recordFor('unconfirmed'), 'review'), /verified_recipient_changed_or_unconfirmed/);
  const missing = { ...recordFor('customer'), subject_id: randomUUID() };
  await denied(await buildReviewSql(missing, 'plan'), /subject_not_found/);
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await denied(`set role ${role};\n` + await buildReviewSql(recordFor('customer'), 'review'), /operator_required/);
  }
  const script = await buildReviewSql(recordFor('customer'), 'plan');
  await denied(script.replace(REVIEWED_SCHEMA.sha256, '0'.repeat(64)), /schema_review_required/);
  pass('wrong recipient, unconfirmed or absent subject, client roles and unreviewed schema fail closed');

  assert.deepEqual(fingerprints(), before);
  pass('all review/denial paths leave every fixture table byte-for-byte unchanged');
} finally {
  // Exact owned fixtures only, in the guarded disposable local database.
  // This local override removes synthetic metadata for which no file bytes exist.
  // Real file deletion MUST use the Storage API; never copy this into operations.
  if (fixturesCommitted) sql(`begin;
    set local storage.allow_delete_query = 'true';
    delete from storage.objects where id in (${q(ids.object)},${q(ids.otherObject)});
    delete from app_private.abuse_quota_operations where id=${q(ids.operation)};
    delete from public.platform_feedback where id in (${q(ids.feedback)},${q(ids.otherFeedback)});
    delete from public.provider_profiles where id in (${q(ids.listing)},${q(ids.otherListing)});
    delete from auth.users where id in (${actorIds});
  commit;`);
  for (const table of tables) assert.equal(sql(`select count(*) from ${table};`), '0', 'Fixture cleanup: ' + table);
}
const directory = join(REPO_ROOT, 'audit-artifacts/r9/checkpoint3');
await mkdir(directory, { recursive: true });
await writeFile(join(directory, 'isolated-query-verification.json'), JSON.stringify({
  checkpoint: 'R9 checkpoint 3', date: '2026-12-10', schema: REVIEWED_SCHEMA,
  project, checks, passed: checks.length, fixtureCleanup: 'all owned tables empty',
  productionRequests: false, emailsSent: false, objectBytesUploaded: false,
  previousR1ToR8SuitesRepeated: false,
}, null, 2) + '\n');
console.log(`PASS ${checks.length} new R9 isolated review scenarios; fixtures removed; no production requests or emails`);
