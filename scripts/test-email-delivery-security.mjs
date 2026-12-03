import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// Dedicated disposable stack only. Creates temporary test identities without
// sending emails; no owner account, hosted database or browser is accessed.
const workdir = process.argv[2];
if (!workdir) throw new Error('Pass the dedicated R5 disposable workdir');
let status;
try {
  status = JSON.parse(execFileSync(process.platform === 'win32' ? 'supabase.exe' : 'supabase',
    ['status', '--workdir', workdir, '--output', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
} catch { throw new Error('Dedicated R5 local Supabase is unavailable'); }
assert.equal(status.API_URL, 'http://127.0.0.1:55521');
assert.equal(new URL(status.DB_URL).port, '55522');
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
const anon = createClient(status.API_URL, status.ANON_KEY, options);
const actors = {};
const created = [];
const providerId = randomUUID();
const privateAddress = `private-recipient-${randomBytes(4).toString('hex')}@example.invalid`;
const run = randomBytes(6).toString('hex');
let checks = 0;
function passed(label) { checks++; console.log(`PASS ${label}`); }
async function rpcHttp(key, id, result) {
  const response = await fetch(`${status.API_URL}/rest/v1/rpc/record_contact_request_email_delivery`, {
    method: 'POST', headers: { apikey: status.ANON_KEY, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ target_contact_request_id: id, target_email_delivery_status: result }),
  });
  const text = await response.text();
  assert.ok(!text.includes(privateAddress));
  return { status: response.status, text };
}
async function inquiry() {
  const result = await actors.customer.client.from('contact_requests').insert({
    provider_profile_id: providerId, sender_user_id: actors.customer.id,
    sender_name: 'Disposable customer', sender_email: 'public-customer@example.invalid', message: 'Disposable inquiry',
  }).select('id,delivery_method,email_delivery_status').single();
  assert.equal(result.error, null);
  assert.equal(result.data.delivery_method, 'email');
  assert.equal(result.data.email_delivery_status, 'pending');
  return result.data.id;
}
async function record(id) {
  const result = await admin.from('contact_requests').select('email_delivery_status,email_delivery_error,email_delivered_at,updated_at').eq('id', id).single();
  assert.equal(result.error, null);
  return result.data;
}
try {
  assert.equal((await admin.auth.admin.listUsers()).data.users.length, 0, 'Dedicated stack must start without accounts');
  for (const [name, role] of [['customer', 'user'], ['unrelated', 'user'], ['provider', 'provider'], ['administrator', 'user'], ['missingProfile', 'user']]) {
    const email = `r5-${name.toLowerCase()}-${run}@example.test`;
    const password = randomBytes(24).toString('base64url');
    const createdUser = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role, full_name: 'Disposable fixture' } });
    assert.equal(createdUser.error, null);
    const id = createdUser.data.user.id;
    created.push(id);
    const client = createClient(status.API_URL, status.ANON_KEY, options);
    const login = await client.auth.signInWithPassword({ email, password });
    assert.equal(login.error, null);
    actors[name] = { id, client, token: login.data.session.access_token };
  }
  assert.equal((await admin.from('profiles').update({ role: 'admin' }).eq('id', actors.administrator.id)).error, null);
  assert.equal((await admin.from('profiles').delete().eq('id', actors.missingProfile.id)).error, null);
  assert.equal((await admin.from('provider_profiles').insert({ id: providerId, user_id: actors.provider.id, slug: `r5-email-${run}`, display_name: 'Disposable provider', status: 'active', contact_delivery_method: 'email', accept_new_inquiries: true })).error, null);
  assert.equal((await admin.from('provider_notification_preferences').upsert({ provider_profile_id: providerId, notification_email: privateAddress })).error, null);

  const requestId = await inquiry();
  passed('authenticated inquiry derives pending relay state without client delivery fields');
  for (const [name, actor] of Object.entries(actors)) {
    const denied = await rpcHttp(actor.token, requestId, 'sent');
    assert.ok([401, 403, 404].includes(denied.status), `${name} acknowledgement must be denied`);
    assert.equal((await record(requestId)).email_delivery_status, 'pending');
    passed(`${name} cannot acknowledge delivery over the real API`);
  }
  const deniedAnon = await rpcHttp(status.ANON_KEY, requestId, 'sent');
  assert.ok([401, 403, 404].includes(deniedAnon.status));
  passed('anonymous acknowledgement is denied over the real API');
  for (const name of ['customer', 'unrelated', 'missingProfile']) {
    const result = await actors[name].client.from('provider_notification_preferences').select('*');
    assert.equal(result.error, null); assert.equal(result.data.length, 0);
    assert.ok(!JSON.stringify(result.data).includes(privateAddress));
  }
  assert.ok((await anon.from('provider_notification_preferences').select('*')).error);
  for (const name of ['provider', 'administrator']) {
    const own = await actors[name].client.from('provider_notification_preferences').select('notification_email').eq('provider_profile_id', providerId).single();
    assert.equal(own.error, null); assert.equal(own.data.notification_email, privateAddress);
  }
  const publicListing = await anon.from('provider_profiles').select('*').eq('id', providerId).single();
  assert.equal(publicListing.error, null);
  assert.ok(!JSON.stringify(publicListing.data).includes(privateAddress));
  passed('private destination is hidden from unrelated/anonymous clients and public listing data while authorized access remains');

  const forged = await actors.customer.client.from('contact_requests').insert({ provider_profile_id: providerId, sender_user_id: actors.customer.id, sender_name: 'Customer', sender_email: 'customer@example.invalid', message: 'Fake sent', email_delivery_status: 'sent' });
  assert.equal(forged.error?.code, '42501');
  const direct = await actors.customer.client.from('contact_requests').update({ email_delivery_status: 'sent' }).eq('id', requestId);
  assert.equal(direct.error?.code, '42501');
  passed('direct INSERT and UPDATE cannot forge completed delivery');
  const accepted = await rpcHttp(status.SERVICE_ROLE_KEY, requestId, 'sent');
  assert.equal(accepted.status, 204);
  const first = await record(requestId);
  assert.equal(first.email_delivery_status, 'sent'); assert.ok(first.email_delivered_at);
  assert.equal((await rpcHttp(status.SERVICE_ROLE_KEY, requestId, 'sent')).status, 204);
  assert.deepEqual(await record(requestId), first);
  const conflict = await rpcHttp(status.SERVICE_ROLE_KEY, requestId, 'failed');
  assert.equal(conflict.status, 409); assert.ok(conflict.text.includes('PT409'));
  passed('service acknowledgement persists, exact retry is read-only, and a conflicting result returns HTTP 409');

  const failedId = await inquiry();
  assert.equal((await admin.rpc('record_contact_request_email_delivery', { target_contact_request_id: failedId, target_email_delivery_status: 'failed', target_email_delivery_error: `SMTP ${privateAddress} password-canary` })).error, null);
  const failed = await actors.customer.client.from('contact_requests').select('email_delivery_error,email_delivered_at').eq('id', failedId).single();
  assert.equal(failed.error, null); assert.equal(failed.data.email_delivery_error, 'Email delivery failed.');
  assert.equal(failed.data.email_delivered_at, null); assert.ok(!JSON.stringify(failed.data).includes(privateAddress));
  passed('trusted failed delivery exposes only generic diagnostics to its sender');
  const racingId = await inquiry();
  const raced = await Promise.all(['sent', 'failed'].map(value => rpcHttp(status.SERVICE_ROLE_KEY, racingId, value)));
  assert.deepEqual(raced.map(value => value.status).sort(), [204, 409]);
  const winning = (await record(racingId)).email_delivery_status;
  assert.equal(winning, raced[0].status === 204 ? 'sent' : 'failed');
  passed('simultaneous contradictory acknowledgements produce one winner and one real conflict');
} finally {
  for (const id of created) assert.equal((await admin.auth.admin.deleteUser(id)).error, null);
  assert.equal((await admin.auth.admin.listUsers()).data.users.length, 0);
  for (const table of ['profiles', 'provider_profiles', 'provider_notification_preferences', 'contact_requests']) {
    const count = await admin.from(table).select('*', { count: 'exact', head: true });
    assert.equal(count.error, null); assert.equal(count.count, 0, `${table} fixtures must be removed`);
  }
}
console.log(`${checks} real API security checks passed; temporary accounts/data removed. No email sent.`);
