import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import { createClient } from '@supabase/supabase-js';
import { runInquiryEmailOperations } from './test-inquiry-email-operations.mjs';

// A real worker-handler -> local PostgREST -> local SMTP -> durable ack flow.
// Refuse hosted targets. SMTP binds only loopback; no app/browser/inbox access.
const workdir = process.argv[2];
assert.ok(workdir, 'Pass the dedicated R6 isolated workdir');
const project = 'myrealhub-r6-idempotency-20261203';
const config = readFileSync(join(resolve(workdir), 'supabase/config.toml'), 'utf8');
assert.ok(config.includes('project_id = "' + project + '"'));
assert.match(config, /\[db\.seed\][^\[]*enabled = false/);
const status = JSON.parse(execFileSync(process.platform === 'win32' ? 'supabase.exe' : 'supabase',
  ['status', '--workdir', workdir, '--output', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
assert.equal(status.API_URL, 'http://127.0.0.1:55621');
assert.equal(new URL(status.DB_URL).hostname, '127.0.0.1'); assert.equal(new URL(status.DB_URL).port, '55622');
const docker = process.env.R6_TEST_DOCKER ?? (process.platform === 'win32'
  ? join(process.env.LOCALAPPDATA, 'Programs/DockerDesktop/resources/bin/docker.exe') : 'docker');
const sql = statement => execFileSync(docker, ['exec', 'supabase_db_' + project, 'psql', '-X', '-v',
  'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres', '-Atc', statement],
{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
assert.equal(sql('select count(*) from auth.users;'), '0');
assert.equal(sql('select count(*) from app_private.inquiry_email_jobs;'), '0');
assert.equal(sql('select count(*) from app_private.inquiry_worker_dispatches;'), '0');
assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261204030000';"), '1');
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
const accounts = []; const actors = {}; const nonces = new Set();
const runId = randomBytes(6).toString('hex');
const providerId = randomUUID();
const privateAddress = 'private-worker-' + runId + '@example.invalid';
const secret = randomBytes(32).toString('hex');
const accepted = new Map(); const wire = []; const smtpModes = []; const sockets = new Set(); const smtpErrors = [];
let checks = 0; let slowInstalled = false;
const passed = label => { checks++; console.log('PASS ' + label); };
const smtp = createServer(socket => {
  sockets.add(socket); socket.once('close', () => sockets.delete(socket)); socket.on('error', () => {});
  const mode = smtpModes.shift() ?? 'accept';
  let buffer = ''; let dataMode = false; let lines = []; let recipient = '';
  socket.write('220 local-r6 SMTP ready\r\n');
  socket.on('data', chunk => {
    buffer += chunk.toString('latin1');
    let position;
    while ((position = buffer.indexOf('\r\n')) !== -1) {
      const line = buffer.slice(0, position); buffer = buffer.slice(position + 2);
      if (dataMode) {
        if (line !== '.') { lines.push(line.startsWith('..') ? line.slice(1) : line); continue; }
        dataMode = false;
        const raw = Buffer.from(lines.join('\r\n') + '\r\n', 'latin1'); lines = [];
        const headers = raw.toString('utf8').split('\r\n\r\n')[0];
        const key = headers.match(/^Resend-Idempotency-Key:\s*([^\r\n]+)$/im)?.[1];
        wire.push(raw);
        if (!key || recipient !== privateAddress || (accepted.has(key) && !accepted.get(key).equals(raw))) {
          smtpErrors.push('invalid_or_changed_delivery_envelope'); socket.write('550 invalid delivery\r\n'); continue;
        }
        accepted.set(key, raw);
        if (mode === 'drop') { socket.destroy(); return; }
        socket.write('250 2.0.0 accepted\r\n'); continue;
      }
      if (/^(EHLO|HELO)\b/i.test(line)) socket.write('250-local-r6\r\n250 SIZE 200000\r\n');
      else if (/^MAIL FROM:/i.test(line)) socket.write('250 OK\r\n');
      else if (/^RCPT TO:/i.test(line)) {
        recipient = line.match(/<([^>]+)>/)?.[1] ?? '';
        socket.write('250 OK\r\n');
      } else if (/^DATA$/i.test(line)) {
        if (mode === 'temporary') socket.write('450 4.2.0 temporary fixture failure\r\n');
        else if (mode === 'permanent') socket.write('550 5.1.1 permanent fixture rejection\r\n');
        else { dataMode = true; socket.write('354 end with dot\r\n'); }
      } else if (/^QUIT$/i.test(line)) socket.end('221 bye\r\n');
      else if (/^(RSET|NOOP)\b/i.test(line)) socket.write('250 OK\r\n');
      else socket.write('500 unsupported fixture command\r\n');
    }
  });
});
await new Promise((done, reject) => { smtp.once('error', reject); smtp.listen(0, '127.0.0.1', done); });
const runtimeEnv = {
  NODE_ENV: 'test', APP_BASE_URL: 'https://myrealhub.ca', SMTP_HOST: '127.0.0.1',
  SMTP_PORT: String(smtp.address().port), SMTP_SECURE: 'false', SMTP_FROM: 'MyRealHub <no-reply@myrealhub.ca>',
  INQUIRY_EMAIL_WORKER_ENABLED: 'true', INQUIRY_EMAIL_WORKER_SECRET: secret,
};
const state = { logs: [], ackMode: '', beforeStart: null, calls: [] };
const workerClient = { rpc: (name, args) => ({ abortSignal: async signal => {
  state.calls.push(name);
  if (name === 'start_inquiry_email_attempt' && state.beforeStart) {
    const hook = state.beforeStart; state.beforeStart = null; await hook();
  }
  if (name === 'finish_inquiry_email_attempt' && state.ackMode === 'before') {
    state.ackMode = ''; throw new Error('Simulated lost acknowledgement request');
  }
  const result = await admin.rpc(name, args).abortSignal(signal);
  if (name === 'finish_inquiry_email_attempt' && state.ackMode === 'after' && !result.error) {
    state.ackMode = ''; throw new Error('Simulated lost acknowledgement response');
  }
  return result;
} }) };
state.workerClient = workerClient;
const compiled = await build({
  entryPoints: [resolve('app/api/internal/inquiry-email-worker/route.ts')], bundle: true, write: false,
  platform: 'node', format: 'cjs', packages: 'external', tsconfig: resolve('tsconfig.json'),
  plugins: [{ name: 'isolated-worker-infrastructure', setup(builder) {
    builder.onResolve({ filter: /^(server-only|@\/lib\/supabase\/admin)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'js',
      contents: args.path === 'server-only' ? '' : 'export const getSupabaseAdminClient=()=>state.workerClient;' }));
  } }],
});
const compiledModule = { exports: {} };
runInNewContext(compiled.outputFiles[0].text, {
  module: compiledModule, exports: compiledModule.exports, require: createRequire(import.meta.url), state, process: { env: runtimeEnv },
  Buffer, Request, Response, URL, URLSearchParams, AbortSignal, setTimeout, clearTimeout,
  console: { error: message => state.logs.push(message) },
});
const post = compiledModule.exports.POST;
function signed(nonce = randomUUID()) {
  nonces.add(nonce);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const path = '/api/internal/inquiry-email-worker';
  const signature = createHmac('sha256', secret).update(['POST', path, timestamp, nonce, '{}'].join('\n')).digest('hex');
  return new Request('http://127.0.0.1' + path, { method: 'POST', body: '{}', headers: {
    'Content-Type': 'application/json', 'x-myrealhub-worker-timestamp': timestamp,
    'x-myrealhub-worker-nonce': nonce, 'x-myrealhub-worker-signature': signature,
  } });
}
async function invoke(request = signed()) {
  const response = await post(request); const body = await response.json();
  assert.ok(!JSON.stringify(body).includes(privateAddress));
  assert.ok(!JSON.stringify(body).includes(secret));
  return { status: response.status, body };
}
function job(id) {
  return JSON.parse(sql('select row_to_json(j) from app_private.inquiry_email_jobs j where contact_request_id=' + quote(id) + ';'));
}
function history(jobId) {
  return JSON.parse(sql("select coalesce(json_agg(outcome order by attempt_number),'[]') from app_private.inquiry_email_attempts where job_id=" + quote(jobId) + ';'));
}
async function inquiry(inbox = false) {
  assert.equal((await admin.from('provider_profiles').update({
    status: 'active', contact_delivery_method: inbox ? 'in_app' : 'email', new_message_email_enabled: inbox,
  }).eq('id', providerId)).error, null);
  assert.equal((await admin.from('provider_notification_preferences').upsert({
    provider_profile_id: providerId, notification_email: privateAddress,
  })).error, null);
  const result = await actors.customer.client.rpc('create_inquiry_submission', {
    target_submission_id: randomUUID(), target_provider_profile_id: providerId,
    target_sender_name: 'Fixture customer', target_sender_email: 'reply@example.invalid',
    target_subject: 'R6 local SMTP inquiry', target_message: 'Fixture body <script>unsafe</script>',
  });
  assert.equal(result.error, null); assert.equal(result.data.created, true);
  return result.data.contact_request_id;
}
function due(id) {
  sql("update app_private.inquiry_email_jobs set next_attempt_at=clock_timestamp()-interval '1 second' where contact_request_id=" + quote(id) + ';');
}
function expire(id) {
  sql("update app_private.inquiry_email_jobs set lease_expires_at=clock_timestamp()-interval '1 second' where contact_request_id=" + quote(id) + ';');
}
async function oneInquiry(id) {
  const children = await admin.from('contact_request_messages').select('id').eq('contact_request_id', id);
  assert.equal(children.error, null); assert.equal(children.data.length, 1);
  assert.equal(sql('select count(*) from app_private.inquiry_email_jobs where contact_request_id=' + quote(id) + ';'), '1');
}
try {
  for (const [name, role] of [['customer', 'user'], ['provider', 'provider'], ['administrator', 'user'], ['missingProfile', 'user']]) {
    const email = 'r6-worker-' + name.toLowerCase() + '-' + runId + '@example.test';
    const password = randomBytes(24).toString('base64url');
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role, full_name: 'Disposable worker fixture' } });
    assert.equal(created.error, null); accounts.push(created.data.user.id);
    const client = createClient(status.API_URL, status.ANON_KEY, options);
    const login = await client.auth.signInWithPassword({ email, password }); assert.equal(login.error, null);
    actors[name] = { id: created.data.user.id, client };
  }
  assert.equal((await admin.from('profiles').update({ role: 'admin' }).eq('id', actors.administrator.id)).error, null);
  assert.equal((await admin.from('profiles').delete().eq('id', actors.missingProfile.id)).error, null);
  assert.equal((await admin.from('provider_profiles').insert({
    id: providerId, user_id: actors.provider.id, slug: 'r6-worker-' + runId, status: 'active', display_name: 'Disposable worker provider',
  })).error, null);

  const rpcCases = [
    ['claim_inquiry_email_job', { target_nonce: randomUUID(), target_signed_at: new Date().toISOString() }],
    ['prepare_inquiry_email_job', { target_job_id: randomUUID(), target_lease_token: randomUUID(), target_payload: {} }],
    ['start_inquiry_email_attempt', { target_job_id: randomUUID(), target_lease_token: randomUUID() }],
    ['pause_inquiry_email_job', { target_job_id: randomUUID(), target_lease_token: randomUUID(), target_error_code: 'payload_invalid' }],
    ['finish_inquiry_email_attempt', { target_job_id: randomUUID(), target_lease_token: randomUUID(), target_attempt_id: randomUUID(), target_outcome: 'accepted' }],
  ];
  for (const actor of [...Object.values(actors), { client: createClient(status.API_URL, status.ANON_KEY, options) }]) {
    for (const [name, args] of rpcCases) assert.equal((await actor.client.rpc(name, args)).error?.code, '42501');
  }
  passed('customer/provider/admin/missing-profile/anonymous API callers cannot invoke any worker RPC');
  const beforeUnauth = state.calls.length;
  assert.equal((await invoke(new Request('http://127.0.0.1/api/internal/inquiry-email-worker', { method: 'POST', body: '{}' }))).status, 403);
  assert.equal(state.calls.length, beforeUnauth);
  passed('unsigned HTTP requests cannot reach privileged database work');

  let id = await inquiry();
  let before = accepted.size;
  const result = await invoke();
  assert.equal(result.status, 200); assert.equal(result.body.status, 'processed');
  let saved = job(id);
  assert.equal(saved.state, 'sent'); assert.equal(saved.attempt_count, 1);
  assert.deepEqual(history(saved.id), ['accepted']); assert.equal(accepted.size, before + 1);
  const raw = Buffer.from(saved.delivery_payload.raw_base64, 'base64');
  assert.ok(wire.at(-1).equals(raw), 'Transmitted MIME must equal persisted bytes');
  const headers = raw.toString().split('\r\n\r\n')[0];
  assert.equal((headers.match(/^Message-ID:/gim) ?? []).length, 1);
  assert.equal((headers.match(/^Resend-Idempotency-Key:/gim) ?? []).length, 1);
  assert.ok(!raw.toString().includes(secret));
  await oneInquiry(id);
  passed('actual signed handler sends persisted MIME through local SMTP and atomically acknowledges one saved inquiry');

  id = await inquiry(); smtpModes.push('temporary');
  assert.equal((await invoke()).status, 200); saved = job(id);
  assert.equal(saved.state, 'retry_wait'); assert.deepEqual(history(saved.id), ['temporary_failure']);
  const originalRaw = saved.delivery_payload.raw_base64; due(id);
  assert.equal((await invoke()).status, 200);
  assert.equal(job(id).state, 'sent'); assert.equal(job(id).delivery_payload.raw_base64, originalRaw);
  assert.deepEqual(history(saved.id), ['temporary_failure', 'accepted']); await oneInquiry(id);
  passed('real SMTP 450 schedules recovery and same-inquiry retry reuses the original MIME/key');

  id = await inquiry(); smtpModes.push('drop'); before = accepted.size;
  assert.equal((await invoke()).status, 200); saved = job(id);
  assert.equal(saved.state, 'retry_wait'); assert.deepEqual(history(saved.id), ['unknown']); assert.equal(accepted.size, before + 1);
  const firstWire = wire.at(-1); due(id);
  assert.equal((await invoke()).status, 200);
  assert.equal(job(id).state, 'sent'); assert.equal(accepted.size, before + 1);
  assert.ok(wire.at(-1).equals(firstWire), 'Ambiguous retry must keep every MIME byte');
  assert.deepEqual(history(saved.id), ['unknown', 'accepted']); await oneInquiry(id);
  passed('SMTP acceptance followed by socket loss retries the same bytes/key with one logical delivery');

  id = await inquiry(); before = accepted.size; state.ackMode = 'before';
  assert.equal((await invoke()).status, 503); saved = job(id);
  assert.equal(saved.state, 'processing'); assert.deepEqual(history(saved.id), ['started']);
  expire(id); assert.equal((await invoke()).status, 200);
  assert.equal(job(id).state, 'sent'); assert.equal(accepted.size, before + 1);
  assert.deepEqual(history(saved.id), ['unknown', 'accepted']); await oneInquiry(id);
  passed('lost database acknowledgement recovers after lease expiry without duplicate logical email');

  id = await inquiry(); before = accepted.size; state.ackMode = 'after';
  assert.equal((await invoke()).status, 503); assert.equal(job(id).state, 'sent');
  const wireBefore = wire.length;
  assert.equal((await invoke()).body.status, 'idle');
  assert.equal(wire.length, wireBefore); assert.equal(accepted.size, before + 1); await oneInquiry(id);
  passed('lost response after committed acknowledgement does not send again');

  id = await inquiry(); before = accepted.size;
  const replay = signed();
  const raced = await Promise.all([invoke(replay.clone()), invoke(replay.clone())]);
  assert.deepEqual(raced.map(value => value.body.status).sort(), ['processed', 'replayed']);
  assert.equal(accepted.size, before + 1); assert.equal(job(id).attempt_count, 1);
  passed('concurrent replay of a signed nonce is durably single-use');

  id = await inquiry(); saved = job(id); before = accepted.size;
  sql("create function app_private.r6_test_slow_worker_claim() returns trigger language plpgsql as $$begin if new.id=" +
    quote(saved.id) + "::uuid and old.state='ready' and new.state='processing' then perform pg_sleep(1); end if;return new;end;$$;" +
    'create trigger r6_test_slow_worker_claim before update on app_private.inquiry_email_jobs for each row execute function app_private.r6_test_slow_worker_claim();');
  slowInstalled = true;
  const claims = await Promise.all([invoke(), invoke()]);
  sql('drop trigger r6_test_slow_worker_claim on app_private.inquiry_email_jobs;drop function app_private.r6_test_slow_worker_claim();');
  slowInstalled = false;
  assert.deepEqual(claims.map(value => value.body.status).sort(), ['idle', 'processed']);
  assert.equal(accepted.size, before + 1); assert.equal(job(id).attempt_count, 1);
  passed('overlapping different dispatches use one lease and one SMTP attempt');

  id = await inquiry(); before = wire.length;
  state.beforeStart = async () => assert.equal((await admin.from('provider_notification_preferences').update({
    notification_email: 'changed-' + runId + '@example.invalid',
  }).eq('provider_profile_id', providerId)).error, null);
  assert.equal((await invoke()).status, 200); saved = job(id);
  assert.equal(saved.state, 'needs_attention'); assert.equal(saved.last_error_code, 'notification_destination_changed');
  assert.equal(saved.attempt_count, 0); assert.equal(wire.length, before);
  passed('destination changes between claim and send gate pause delivery without rerouting or SMTP');

  id = await inquiry(true); before = wire.length;
  assert.equal((await admin.from('provider_profiles').update({ new_message_email_enabled: false }).eq('id', providerId)).error, null);
  assert.equal((await invoke()).status, 200);
  assert.equal(job(id).state, 'cancelled'); assert.equal(job(id).attempt_count, 0); assert.equal(wire.length, before);
  passed('an optional alert turned off before send is cancelled with no SMTP attempt');

  id = await inquiry(); before = wire.length; runtimeEnv.SMTP_PASSWORD = 'incomplete-config';
  assert.equal((await invoke()).status, 200); saved = job(id);
  assert.equal(saved.state, 'needs_attention'); assert.equal(saved.last_error_code, 'worker_configuration_invalid');
  assert.equal(saved.attempt_count, 0); assert.equal(wire.length, before); delete runtimeEnv.SMTP_PASSWORD;
  passed('missing/partial SMTP configuration retains the inquiry and records attention without a send');

  id = await inquiry(); smtpModes.push('permanent');
  assert.equal((await invoke()).status, 200); saved = job(id);
  assert.equal(saved.state, 'needs_attention'); assert.deepEqual(history(saved.id), ['permanent_failure']);
  assert.equal((await invoke()).body.status, 'idle'); await oneInquiry(id);
  passed('real SMTP 550 is observable and does not automatically retry');

  id = await inquiry(); smtpModes.push('temporary');
  assert.equal((await invoke()).status, 200);
  sql("update app_private.inquiry_email_jobs set first_attempt_at=clock_timestamp()-interval '23 hours 1 second'," +
    "next_attempt_at=clock_timestamp()-interval '1 second' where contact_request_id=" + quote(id) + ';');
  before = wire.length; assert.equal((await invoke()).status, 200); saved = job(id);
  assert.equal(saved.state, 'needs_attention'); assert.equal(saved.last_error_code, 'idempotency_window_expired');
  assert.equal(saved.attempt_count, 1); assert.equal(wire.length, before);
  passed('safe-window expiry stops the actual handler from starting another SMTP attempt');
  if (process.argv.includes('--operations')) {
    await runInquiryEmailOperations({
      sql,quote,docker,project,admin,actors,post,runtimeEnv,secret,privateAddress,providerId,
      smtpModes,wire,inquiry,job,invoke,passed,nonces,anonymous:createClient(status.API_URL,status.ANON_KEY,options),
    });
  }
  assert.deepEqual(smtpErrors, []);
  assert.ok(state.logs.every(message => message === 'MyRealHub inquiry worker operation failed'));
} finally {
  if (slowInstalled) sql('drop trigger if exists r6_test_slow_worker_claim on app_private.inquiry_email_jobs;drop function if exists app_private.r6_test_slow_worker_claim();');
  assert.equal((await admin.from('provider_profiles').delete().eq('id', providerId)).error, null);
  for (const id of accounts) assert.equal((await admin.auth.admin.deleteUser(id)).error, null);
  if (nonces.size) sql('delete from app_private.inquiry_worker_dispatches where nonce in (' + [...nonces].map(quote).join(',') + ');');
  for (const socket of sockets) socket.destroy();
  await new Promise(done => smtp.close(done));
  assert.equal((await admin.auth.admin.listUsers()).data.users.length, 0);
  for (const table of ['profiles', 'provider_profiles', 'contact_requests', 'contact_request_messages']) {
    const count = await admin.from(table).select('*', { count: 'exact', head: true });
    assert.equal(count.error, null); assert.equal(count.count, 0);
  }
  for (const table of ['inquiry_email_jobs', 'inquiry_email_attempts', 'inquiry_worker_dispatches', 'inquiry_email_recoveries', 'inquiry_email_dispatch_events']) {
    assert.equal(sql('select count(*) from app_private.' + table + ';'), '0');
  }
}
console.log(checks + ' real handler/database/local-SMTP checks passed; fixtures removed. No real email sent.');
