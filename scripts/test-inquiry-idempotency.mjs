import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';

// This harness talks only to a dedicated seed-free local Auth/PostgREST stack.
// Passwords and keys stay in memory. It never connects to the app or sends mail.
const workdir = process.argv[2];
const outboxMode = process.argv.includes('--outbox');
assert.ok(workdir, 'Pass the dedicated R6 isolated workdir');
const project = 'myrealhub-r6-idempotency-20261203';
const config = readFileSync(join(resolve(workdir), 'supabase/config.toml'), 'utf8');
assert.ok(config.includes('project_id = "' + project + '"'), 'Dedicated R6 project required');
assert.match(config, /\[db\.seed\][^\[]*enabled = false/);
let status;
try {
  status = JSON.parse(execFileSync(process.platform === 'win32' ? 'supabase.exe' : 'supabase',
    ['status', '--workdir', workdir, '--output', 'json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
} catch { throw new Error('Dedicated R6 local Supabase is unavailable'); }
assert.equal(status.API_URL, 'http://127.0.0.1:55621');
assert.equal(new URL(status.DB_URL).hostname, '127.0.0.1');
assert.equal(new URL(status.DB_URL).port, '55622');
const docker = process.env.R6_TEST_DOCKER ?? (process.platform === 'win32'
  ? join(process.env.LOCALAPPDATA, 'Programs/DockerDesktop/resources/bin/docker.exe') : 'docker');
const container = 'supabase_db_' + project;
function sql(statement) {
  return execFileSync(docker, ['exec', container, 'psql', '-X', '-v', 'ON_ERROR_STOP=1',
    '-U', 'postgres', '-d', 'postgres', '-Atc', statement],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
assert.equal(sql('select count(*) from auth.users;'), '0', 'Dedicated stack must start without accounts');
assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261204010000';"), '1');
if (outboxMode) assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261204020000';"), '1');
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
const actors = {};
const created = [];
const providerId = randomUUID();
const otherProviderId = randomUUID();
const privateAddress = 'private-' + randomBytes(6).toString('hex') + '@example.invalid';
const run = randomBytes(6).toString('hex');
const raceId = randomUUID();
let checks = 0;
let slowTriggerInstalled = false;
let queueFailureInstalled = false;
const passed = (label) => { checks++; console.log('PASS ' + label); };
const input = (key, changes = {}) => ({
  target_submission_id: key, target_provider_profile_id: providerId,
  target_sender_name: 'Disposable customer', target_sender_email: 'public-reply@example.invalid',
  target_sender_phone: null, target_subject: 'R6 isolated inquiry',
  target_message: 'Original inquiry body', ...changes,
});
async function rpc(actor, name, args) {
  const response = await fetch(status.API_URL + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: status.ANON_KEY, Authorization: 'Bearer ' + actor.token,
      'Content-Type': 'application/json' }, body: JSON.stringify(args),
  });
  const body = await response.json();
  assert.ok(!JSON.stringify(body).includes(privateAddress), 'Private recipient leaked in RPC response');
  return { status: response.status, body };
}
const submit = (actor, key, changes) => rpc(actor, 'create_inquiry_submission', input(key, changes));
const recover = (actor, key) => rpc(actor, 'get_inquiry_submission_receipt', { target_submission_id: key });
async function assertSingle(key, senderId, expectedMessage = 'Original inquiry body') {
  const rows = await admin.from('contact_requests').select('id,message,sender_user_id')
    .eq('submission_id', key).eq('sender_user_id', senderId);
  assert.equal(rows.error, null); assert.equal(rows.data.length, 1);
  assert.equal(rows.data[0].message, expectedMessage);
  const messages = await admin.from('contact_request_messages').select('id')
    .eq('contact_request_id', rows.data[0].id);
  assert.equal(messages.error, null); assert.equal(messages.data.length, 1);
  if (outboxMode) assert.equal(sql("select count(*) from app_private.inquiry_email_jobs where contact_request_id='" + rows.data[0].id + "';"), '1');
  return rows.data[0].id;
}
function job(requestId) {
  assert.match(requestId, /^[a-f0-9-]{36}$/);
  return JSON.parse(sql("select row_to_json(j) from app_private.inquiry_email_jobs j where contact_request_id='" + requestId + "';"));
}
function installSlowTrigger() {
  // Only this generated fixture ID sleeps. Observing a real advisory lock wait
  // proves overlap, rather than assuming Promise.all alone forced concurrency.
  assert.match(raceId, /^[a-f0-9-]{36}$/);
  sql("create function app_private.r6_test_slow_insert() returns trigger language plpgsql as $$begin " +
    "if new.submission_id='" + raceId + "'::uuid then perform pg_sleep(2); end if; return new; end;$$;" +
    'create trigger r6_test_slow_insert before insert on public.contact_requests ' +
    'for each row execute function app_private.r6_test_slow_insert();');
  slowTriggerInstalled = true;
}
function removeSlowTrigger() {
  sql('drop trigger if exists r6_test_slow_insert on public.contact_requests; ' +
    'drop function if exists app_private.r6_test_slow_insert();');
  slowTriggerInstalled = false;
}
async function loseHttpResponse(actor, key, commitFirst) {
  let upstream;
  const server = createServer(async (request, response) => {
    try {
      for await (const chunk of request) void chunk;
      if (commitFirst) upstream = await submit(actor, key);
      response.destroy(); // Deliberately cut the real HTTP response.
    } catch {
      response.destroy();
    }
  });
  await new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  try {
    const address = server.address();
    await assert.rejects(fetch('http://127.0.0.1:' + address.port, {
      method: 'POST', body: JSON.stringify(input(key)),
    }), TypeError);
    if (commitFirst) assert.equal(upstream?.status, 200, 'Database committed before proxy lost the response');
    else assert.equal(upstream, undefined, 'Transport failed before database creation');
  } finally {
    await new Promise((done) => server.close(done));
  }
}

try {
  for (const [name, role] of [
    ['customer', 'user'], ['unrelated', 'user'], ['provider', 'provider'], ['otherProvider', 'provider'],
    ['administrator', 'user'], ['missingProfile', 'user'],
  ]) {
    const email = 'r6-' + name.toLowerCase() + '-' + run + '@example.test';
    const password = randomBytes(24).toString('base64url');
    const result = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { role, full_name: 'Disposable R6 fixture' },
    });
    assert.equal(result.error, null);
    const id = result.data.user.id; created.push(id);
    const client = createClient(status.API_URL, status.ANON_KEY, options);
    const login = await client.auth.signInWithPassword({ email, password });
    assert.equal(login.error, null);
    actors[name] = { id, client, token: login.data.session.access_token };
  }
  assert.equal((await admin.from('profiles').update({ role: 'admin' }).eq('id', actors.administrator.id)).error, null);
  assert.equal((await admin.from('profiles').delete().eq('id', actors.missingProfile.id)).error, null);
  assert.equal((await admin.from('provider_profiles').insert([
    { id: providerId, user_id: actors.provider.id, slug: 'r6-main-' + run,
      display_name: 'Disposable provider', status: 'active', contact_delivery_method: 'email' },
    { id: otherProviderId, user_id: actors.otherProvider.id, slug: 'r6-other-' + run,
      display_name: 'Other disposable provider', status: 'active', contact_delivery_method: 'in_app' },
  ])).error, null);
  assert.equal((await admin.from('provider_notification_preferences').upsert({
    provider_profile_id: providerId, notification_email: privateAddress,
  })).error, null);

  installSlowTrigger();
  const inFlight = [submit(actors.customer, raceId), submit(actors.customer, raceId)];
  let overlap = false;
  for (let sample = 0; sample < 12 && !overlap; sample++) {
    await delay(100);
    overlap = Number(sql("select count(*) from pg_stat_activity where wait_event='advisory' " +
      "and query like '%create_inquiry_submission%';")) > 0;
  }
  const race = await Promise.all(inFlight);
  removeSlowTrigger();
  assert.ok(overlap, 'The requests must demonstrably overlap at the database lock');
  assert.deepEqual(race.map(value => value.status), [200, 200]);
  assert.deepEqual(race.map(value => value.body.created).sort(), [false, true]);
  assert.equal(race[0].body.contact_request_id, race[1].body.contact_request_id);
  assert.equal(await assertSingle(raceId, actors.customer.id), race[0].body.contact_request_id);
  passed('overlapping HTTP requests wait on the same database lock and create one inquiry/message');

  const first = race[0].body;
  if (outboxMode) {
    const queued = job(first.contact_request_id);
    assert.equal(queued.state, 'ready'); assert.equal(queued.notification_kind, 'relay');
    assert.equal(queued.recipient_email, privateAddress); assert.equal(queued.attempt_count, 0);
    assert.equal(queued.delivery_payload, null); assert.equal(queued.first_attempt_at, null);
    assert.equal(queued.message_snapshot.message, 'Original inquiry body');
    passed('concurrent creation atomically persists one private ready job without an invented send attempt');
  }
  const repeat = await submit(actors.customer, raceId);
  assert.equal(repeat.status, 200);
  assert.deepEqual(repeat.body, { ...first, created: false });
  const lookup = await recover(actors.customer, raceId);
  assert.equal(lookup.status, 200); assert.deepEqual(lookup.body, repeat.body);
  assert.deepEqual(Object.keys(lookup.body).sort(), [
    'contact_request_id', 'created', 'created_at', 'delivery_method', 'email_delivery_status',
    'provider_profile_id', 'submission_id',
  ]);
  passed('replays and receipt recovery return the same minimal receipt without private data');

  const conflict = await submit(actors.customer, raceId, { target_message: 'Changed content' });
  assert.equal(conflict.status, 409); assert.equal(conflict.body.code, 'PT409');
  const otherTarget = await submit(actors.customer, raceId, { target_provider_profile_id: otherProviderId });
  assert.equal(otherTarget.status, 409);
  await assertSingle(raceId, actors.customer.id);
  passed('changed content or provider returns HTTP 409 and preserves the original');

  const beforeCommitId = randomUUID();
  await loseHttpResponse(actors.customer, beforeCommitId, false);
  assert.equal((await recover(actors.customer, beforeCommitId)).body, null);
  assert.equal((await submit(actors.customer, beforeCommitId)).body.created, true);
  await assertSingle(beforeCommitId, actors.customer.id);
  passed('connection loss before creation permits retry with the same key and one inquiry');

  const afterCommitId = randomUUID();
  await loseHttpResponse(actors.customer, afterCommitId, true);
  const committed = await recover(actors.customer, afterCommitId);
  assert.equal(committed.status, 200); assert.equal(committed.body.created, false);
  assert.equal((await submit(actors.customer, afterCommitId)).body.created, false);
  assert.equal(await assertSingle(afterCommitId, actors.customer.id), committed.body.contact_request_id);
  passed('a committed inquiry survives a lost HTTP response and recovers without another record/message');

  const intentional = await submit(actors.customer, randomUUID());
  assert.equal(intentional.status, 200); assert.equal(intentional.body.created, true);
  assert.notEqual(intentional.body.contact_request_id, first.contact_request_id);
  passed('an explicit new intent may deliberately reuse the same text');

  assert.equal((await recover(actors.unrelated, raceId)).body, null);
  const ownScope = await submit(actors.unrelated, raceId);
  assert.equal(ownScope.status, 200); assert.equal(ownScope.body.created, true);
  assert.notEqual(ownScope.body.contact_request_id, first.contact_request_id);
  await assertSingle(raceId, actors.unrelated.id);
  passed('the same UUID cannot recover another account data and is independently scoped to the caller');

  for (const name of ['administrator', 'missingProfile']) {
    assert.equal((await submit(actors[name], randomUUID())).status, 403);
    assert.equal((await recover(actors[name], raceId)).status, 403);
    passed(name + ' cannot create inquiries or recover sender receipts');
  }
  for (const [name, token] of [['anonymous API', status.ANON_KEY], ['service role', status.SERVICE_ROLE_KEY]]) {
    assert.ok([401, 403, 404].includes((await submit({ token }, randomUUID())).status));
    assert.ok([401, 403, 404].includes((await recover({ token }, raceId)).status));
    passed(name + ' cannot invoke the authenticated sender API');
  }
  assert.equal((await submit(actors.provider, randomUUID())).status, 403);
  assert.equal((await recover(actors.provider, raceId)).body, null);
  assert.equal((await submit(actors.provider, randomUUID(), { target_provider_profile_id: otherProviderId })).status, 200);
  passed('providers may contact another listing, but cannot contact themselves or use sender receipt recovery for customers');

  const forged = await actors.customer.client.from('contact_requests').insert({
    provider_profile_id: providerId, sender_user_id: actors.customer.id, sender_name: 'Customer',
    sender_email: 'public-reply@example.invalid', message: 'Forged keyed insertion',
    submission_id: randomUUID(), submission_fingerprint: '0'.repeat(64),
  });
  assert.equal(forged.error?.code, '42501');
  passed('direct keyed INSERT cannot bypass database normalization and identity binding');

  if (outboxMode) {
    for (const actor of [...Object.values(actors), { token: status.ANON_KEY }, { token: status.SERVICE_ROLE_KEY }]) {
      const response = await fetch(status.API_URL + '/rest/v1/inquiry_email_jobs?select=*', {
        headers: { apikey: status.ANON_KEY, Authorization: 'Bearer ' + actor.token, 'Accept-Profile': 'app_private' },
      });
      assert.equal(response.status, 406);
      assert.ok(!(await response.text()).includes(privateAddress));
    }
    passed('the private outbox schema is unavailable through the Data API for every role');

    const acknowledged = await rpc({ token: status.SERVICE_ROLE_KEY }, 'record_contact_request_email_delivery', {
      target_contact_request_id: first.contact_request_id, target_email_delivery_status: 'sent',
    });
    assert.equal(acknowledged.status, 403);
    assert.equal(acknowledged.body.code, '42501');
    const direct = await admin.from('contact_requests').update({ email_delivery_status: 'sent' }).eq('id', first.contact_request_id);
    assert.equal(direct.error?.code, '42501');
    assert.equal(job(first.contact_request_id).state, 'ready');
    assert.equal((await recover(actors.customer, raceId)).body.email_delivery_status, 'pending');
    passed('legacy service acknowledgements and direct result writes cannot bypass queued delivery');

    assert.equal((await admin.from('provider_profiles').update({
      contact_delivery_method: 'in_app', new_message_email_enabled: false,
    }).eq('id', providerId)).error, null);
    const optedOut = await submit(actors.customer, randomUUID());
    assert.equal(optedOut.status, 200); assert.equal(optedOut.body.email_delivery_status, 'not_requested');
    assert.equal(sql("select count(*) from app_private.inquiry_email_jobs where contact_request_id='" +
      optedOut.body.contact_request_id + "';"), '0');
    assert.equal((await admin.from('provider_profiles').update({ new_message_email_enabled: true }).eq('id', providerId)).error, null);
    const optedIn = await submit(actors.customer, randomUUID());
    assert.equal(optedIn.status, 200); assert.equal(optedIn.body.email_delivery_status, 'pending');
    assert.equal(job(optedIn.body.contact_request_id).notification_kind, 'inbox_alert');
    passed('inbox opt-out saves without a job while opt-in atomically adds an alert job');

    assert.equal((await admin.from('provider_notification_preferences').delete().eq('provider_profile_id', providerId)).error, null);
    const missingRecipientId = randomUUID();
    const missingRecipient = await submit(actors.customer, missingRecipientId);
    assert.equal(missingRecipient.status, 200); assert.equal(missingRecipient.body.created, true);
    assert.equal(missingRecipient.body.email_delivery_status, 'failed');
    const missingJob = job(missingRecipient.body.contact_request_id);
    assert.equal(missingJob.state, 'needs_attention'); assert.equal(missingJob.last_error_code, 'recipient_unavailable');
    assert.equal(missingJob.recipient_email, null); assert.equal(missingJob.attempt_count, 0);
    await assertSingle(missingRecipientId, actors.customer.id);
    passed('missing notification configuration retains the inquiry/message and records a recoverable failure job');
    assert.equal((await admin.from('provider_notification_preferences').upsert({
      provider_profile_id: providerId, notification_email: privateAddress,
    })).error, null);

    const failureSubject = 'R6 queue failure ' + run;
    const failedId = randomUUID();
    sql("create function app_private.r6_test_fail_queue() returns trigger language plpgsql as $$begin " +
      "if new.message_snapshot->>'subject'='" + failureSubject + "' then " +
      "raise exception 'simulated_queue_persistence_failure' using errcode='P0001'; end if; return new; end;$$;" +
      'create trigger r6_test_fail_queue before insert on app_private.inquiry_email_jobs ' +
      'for each row execute function app_private.r6_test_fail_queue();');
    queueFailureInstalled = true;
    const failed = await submit(actors.customer, failedId, {
      target_subject: failureSubject, target_message: 'Queue failure ' + run,
    });
    assert.equal(failed.body.code, 'P0001');
    assert.equal((await recover(actors.customer, failedId)).body, null);
    assert.equal(sql("select count(*) from public.contact_request_messages where body='Queue failure " + run + "';"), '0');
    sql('drop trigger r6_test_fail_queue on app_private.inquiry_email_jobs;drop function app_private.r6_test_fail_queue();');
    queueFailureInstalled = false;
    const retried = await submit(actors.customer, failedId, {
      target_subject: failureSubject, target_message: 'Queue failure ' + run,
    });
    assert.equal(retried.status, 200); assert.equal(retried.body.created, true);
    await assertSingle(failedId, actors.customer.id, 'Queue failure ' + run);
    passed('real API queue persistence failure rolls back parent/message/key and same-ID retry succeeds once');
  }

  assert.equal((await admin.from('provider_profiles').update({ accept_new_inquiries: false })
    .eq('id', providerId)).error, null);
  assert.equal((await submit(actors.customer, raceId)).body.created, false);
  assert.equal((await submit(actors.customer, randomUUID())).status, 403);
  assert.equal((await admin.from('provider_profiles').update({ status: 'inactive' }).eq('id', providerId)).error, null);
  assert.equal((await recover(actors.customer, raceId)).body.contact_request_id, first.contact_request_id);
  assert.equal((await submit(actors.customer, raceId)).body.created, false);
  passed('pausing or unlisting blocks new inquiries while existing submission recovery still works');
} finally {
  if (slowTriggerInstalled) removeSlowTrigger();
  if (queueFailureInstalled) sql('drop trigger if exists r6_test_fail_queue on app_private.inquiry_email_jobs;drop function if exists app_private.r6_test_fail_queue();');
  // Remove provider-owned conversations before accounts; prove all fixtures gone.
  assert.equal((await admin.from('provider_profiles').delete().in('id', [providerId, otherProviderId])).error, null);
  for (const id of created) assert.equal((await admin.auth.admin.deleteUser(id)).error, null);
  assert.equal((await admin.auth.admin.listUsers()).data.users.length, 0);
  for (const table of ['profiles', 'provider_profiles', 'provider_notification_preferences', 'contact_requests', 'contact_request_messages']) {
    const count = await admin.from(table).select('*', { count: 'exact', head: true });
    assert.equal(count.error, null); assert.equal(count.count, 0, table + ' fixtures must be removed');
  }
  assert.equal(sql("select count(*) from pg_proc where proname in ('r6_test_slow_insert','r6_test_fail_queue');"), '0');
  if (outboxMode) assert.equal(sql('select count(*) from app_private.inquiry_email_jobs;'), '0');
}
console.log(checks + ' real Auth/API ' + (outboxMode ? 'idempotency/outbox' : 'idempotency') + ' checks passed; fixtures removed. No email sent.');
