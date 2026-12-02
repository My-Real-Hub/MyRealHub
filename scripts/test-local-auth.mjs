import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// Disposable local Supabase only. Never accepts a hosted URL or credentials.
// No app pages or browser sessions are accessed. Mail stays in local Mailpit.
const workdir = process.argv[2];
if (!workdir) throw new Error('Pass the disposable Supabase workdir');
const status = JSON.parse(execFileSync(process.platform === 'win32' ? 'supabase.exe' : 'supabase',
  ['status', '--workdir', workdir, '--output', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
assert.equal(status.API_URL, 'http://127.0.0.1:55421', 'Requires cleanup disposable API on port 55421');
assert.equal(new URL(status.DB_URL).port, '55422', 'Requires cleanup disposable database');
const mailUrl = status.MAILPIT_URL || status.INBUCKET_URL;
assert.equal(new URL(mailUrl).hostname, '127.0.0.1');
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
const client = createClient(status.API_URL, status.ANON_KEY, options);
const email = `cleanup-${Date.now()}-${randomBytes(4).toString('hex')}@example.test`;
const password = randomBytes(24).toString('base64url');
let userId;
const mailIds = new Set();
let checks = 0;
function passed(name) { checks++; console.log(`PASS ${name}`); }
async function confirmationMail(previousIds = new Set()) {
  for (let index = 0; index < 40; index++) {
    const list = await (await fetch(`${mailUrl}/api/v1/messages`)).json();
    for (const item of list.messages || []) {
      if (!item.To?.some(to => to.Address === email)) continue;
      mailIds.add(item.ID);
      if (previousIds.has(item.ID)) continue;
      const detail = await (await fetch(`${mailUrl}/api/v1/message/${item.ID}`)).json();
      const match = (detail.HTML || detail.Text || '').match(/https?:[^\s"<>]+\/auth\/(?:v1\/verify|confirm)\?[^\s"<>]+/);
      if (match) return match[0].replaceAll('&amp;', '&');
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Confirmation email did not arrive in the isolated mailbox');
}
async function verify(url) {
  const link = new URL(url);
  if (link.origin === status.API_URL) {
    const response = await fetch(url, { redirect: 'manual' }); // Never follow into an app origin.
    assert.equal(response.status, 303);
    const destination = new URL(response.headers.get('location'));
    return destination.searchParams.get('error_code') || new URLSearchParams(destination.hash.slice(1)).get('error_code');
  }
  assert.equal(link.origin, 'http://localhost:3000');
  assert.equal(link.pathname, '/auth/confirm');
  assert.equal(link.searchParams.get('type'), 'signup');
  const verified = await client.auth.verifyOtp({ token_hash: link.searchParams.get('token_hash'), type: 'signup' });
  return verified.error?.code ?? null;
}
try {
  const signup = await client.auth.signUp({ email, password, options: { data: { full_name: 'Disposable cleanup customer', role: 'user' }, emailRedirectTo: 'http://localhost:3000/auth/callback' } });
  assert.equal(signup.error, null, 'Disposable public signup must succeed');
  assert.ok(signup.data.user?.id);
  userId = signup.data.user.id;
  assert.equal(signup.data.session, null, 'Signup cannot establish an unconfirmed session');
  passed('signup creates an unconfirmed account without a session');
  const denied = await client.auth.signInWithPassword({ email, password });
  assert.equal(denied.error?.code, 'email_not_confirmed');
  assert.equal(denied.data.session, null);
  passed('real Auth denies password login before email confirmation');
  await confirmationMail();
  const earlier = new Set(mailIds);
  await new Promise(resolve => setTimeout(resolve, 1200));
  const resend = await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: 'http://localhost:3000/auth/callback' } });
  assert.equal(resend.error, null, 'Resend request must succeed');
  const link = await confirmationMail(earlier);
  passed('resend produces a second confirmation email in the isolated mailbox');
  assert.equal(await verify(link), null, 'Confirmation must succeed without fetching app pages');
  const signedIn = await client.auth.signInWithPassword({ email, password });
  assert.equal(signedIn.error, null, 'Confirmed login must succeed');
  assert.ok(signedIn.data.session);
  passed('resent confirmation link verifies the account and enables login');
  assert.equal(await verify(link), 'otp_expired');
  passed('reused confirmation token is rejected by real Auth');
  const snapshot = await client.from('profiles').select('role,settings_revision::text').eq('id', userId).single();
  assert.equal(snapshot.error, null, 'Profile snapshot must be readable');
  assert.equal(snapshot.data.role, 'user');
  assert.equal(typeof snapshot.data.settings_revision, 'string');
  passed('signup creates the correct application profile with an exact text revision');
  const fields = { full_name: 'Saved by current form', phone: null, bio: 'Personal biography', avatar_path: null, avatar_url: null };
  const first = await client.rpc('save_account_profile', { expected_revision: snapshot.data.settings_revision, profile_fields: fields });
  assert.equal(first.error, null, 'Current profile must save');
  const response = await fetch(`${status.API_URL}/rest/v1/rpc/save_account_profile`, { method: 'POST', headers: { apikey: status.ANON_KEY, Authorization: `Bearer ${signedIn.data.session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ expected_revision: snapshot.data.settings_revision, profile_fields: { ...fields, full_name: 'Outdated form' } }) });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'PT409');
  passed('stale profile save returns a real HTTP 409 without retries');
  const current = await client.from('profiles').select('full_name').eq('id', userId).single();
  assert.equal(current.data?.full_name, 'Saved by current form');
  const identity = await client.auth.getUser();
  assert.equal(identity.data.user?.user_metadata.full_name, 'Saved by current form');
  passed('failed stale save preserves both profile and Auth display name');
  const repeat = await client.rpc('save_account_profile', { expected_revision: first.data.settings_revision, profile_fields: { ...fields, full_name: 'Saved again' } });
  assert.equal(repeat.error, null);
  passed('the returned revision supports another save without reloading');
} finally {
  if (userId) {
    const removed = await admin.auth.admin.deleteUser(userId);
    assert.equal(removed.error, null, 'Disposable identity cleanup must succeed');
    const remaining = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('id', userId);
    assert.equal(remaining.count, 0, 'Disposable profile must be removed');
  }
  if (mailIds.size) await fetch(`${mailUrl}/api/v1/messages`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ IDs: [...mailIds] }) });
}
console.log(`${checks} isolated Auth/API checks passed; disposable identity removed.`);
