import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';

// Real Auth + private local mail capture + actual SSR callback. No app page,
// browser, hosted account or real inbox is accessed. Tokens stay in memory.
const workdir = process.argv[2];
if (!workdir) throw new Error('Pass the dedicated disposable R5 Supabase workdir');
let status;
try {
  status = JSON.parse(execFileSync(process.platform === 'win32' ? 'supabase.exe' : 'supabase',
    ['status', '--workdir', workdir, '--output', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
} catch { throw new Error('Dedicated disposable Supabase is unavailable'); }
assert.equal(status.API_URL, 'http://127.0.0.1:55521');
assert.equal(new URL(status.DB_URL).port, '55522');
const mailUrl = status.MAILPIT_URL || status.INBUCKET_URL;
assert.equal(new URL(mailUrl).origin, 'http://127.0.0.1:55524');
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
const root = fileURLToPath(new URL('../', import.meta.url));
const built = await build({ entryPoints: [root + 'lib/auth/callback.ts'], bundle: true, write: false, platform: 'node', format: 'cjs' });
const compiled = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(compiled, compiled.exports, createRequire(import.meta.url));
const { resolveAuthCallback } = compiled.exports;
let checks = 0;
function passed(label) { checks++; console.log(`PASS ${label}`); }
function server(jar) {
  return createServerClient(status.API_URL, status.ANON_KEY, { cookies: {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: values => { for (const { name, value } of values) { if (value) jar.set(name, value); else jar.delete(name); } },
  } });
}
async function mail(email, seen) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const list = await (await fetch(`${mailUrl}/api/v1/messages`)).json();
    for (const item of list.messages || []) {
      if (seen.has(item.ID) || !item.To?.some(to => to.Address === email)) continue;
      seen.add(item.ID);
      const detail = await (await fetch(`${mailUrl}/api/v1/message/${item.ID}`)).json();
      const match = (detail.HTML || '').match(/<a\b[^>]*href=["']([^"']+)["']/i);
      if (match) return new URL(match[1].replaceAll('&amp;', '&'));
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Confirmation email did not arrive in the isolated mailbox');
}
async function profile(id) {
  const result = await admin.from('profiles').select('id,email,role,full_name,settings_revision').eq('id', id).single();
  assert.equal(result.error?.code ?? null, null);
  return result.data;
}
async function authEmail(id) {
  const result = await admin.auth.admin.getUserById(id);
  assert.equal(result.error?.code ?? null, null);
  return result.data.user.email;
}
function verifyTemplate(link) {
  assert.equal(link.origin, 'http://localhost:3000');
  assert.equal(link.pathname, '/auth/confirm');
  assert.equal(link.searchParams.get('type'), 'email_change');
  assert.ok(link.searchParams.has('token_hash'));
}
async function scenario(role, first) {
  const run = randomBytes(6).toString('hex');
  const oldEmail = `sync-old-${run}@example.test`;
  const newEmail = `sync-new-${run}@example.test`;
  const privateEmail = `sync-private-${run}@example.invalid`;
  const password = randomBytes(24).toString('base64url');
  const jar = new Map();
  const seen = new Set();
  const client = server(jar);
  const listingId = randomUUID();
  let id;
  try {
    const created = await admin.auth.admin.createUser({ email: oldEmail, password, email_confirm: true, user_metadata: { role, full_name: 'Disposable email identity' } });
    assert.equal(created.error?.code ?? null, null);
    id = created.data.user.id;
    assert.equal((await client.auth.signInWithPassword({ email: oldEmail, password })).error?.code ?? null, null);
    if (role === 'provider') {
      const listing = await admin.from('provider_profiles').insert({ id: listingId, user_id: id, slug: `sync-${run}`, display_name: 'Approved provider', email: 'approved-contact@example.invalid', status: 'active', approved_at: new Date().toISOString() });
      assert.equal(listing.error?.code ?? null, null);
      assert.equal((await admin.from('provider_notification_preferences').upsert({ provider_profile_id: listingId, notification_email: privateEmail })).error?.code ?? null, null);
    }
    const before = await profile(id);
    const requested = await client.auth.updateUser({ email: newEmail });
    assert.equal(requested.error?.code ?? null, null);
    assert.equal(await authEmail(id), oldEmail);
    assert.deepEqual(await profile(id), before);
    const oldLink = await mail(oldEmail, seen);
    const newLink = await mail(newEmail, seen);
    verifyTemplate(oldLink); verifyTemplate(newLink);
    passed(`${role}, ${first} first: both secure-change emails captured; pending request preserves identity and version`);
    const firstJar = new Map();
    const partial = await resolveAuthCallback((first === 'old' ? oldLink : newLink).searchParams, async () => server(firstJar));
    assert.equal(partial, '/login?auth=email-change-pending');
    assert.equal((await server(firstJar).auth.getUser()).data.user, null);
    assert.equal(await authEmail(id), oldEmail);
    assert.deepEqual(await profile(id), before);
    passed(`${role}, ${first} first: first confirmation reports the remaining step without granting a session or changing identity`);
    const final = first === 'old' ? newLink : oldLink;
    const finalJar = new Map(); // Email bearer verification needs no signup/login PKCE cookie.
    const destination = await resolveAuthCallback(final.searchParams, async () => server(finalJar));
    assert.equal(destination, '/settings');
    const authenticated = await server(finalJar).auth.getUser();
    assert.equal(authenticated.error?.code ?? null, null);
    assert.equal(authenticated.data.user?.email, newEmail);
    assert.equal(await authEmail(id), newEmail);
    const after = await profile(id);
    assert.equal(after.email, newEmail);
    assert.equal(after.id, before.id);
    assert.equal(after.role, role);
    assert.equal(after.full_name, before.full_name);
    assert.equal(Number(after.settings_revision), Number(before.settings_revision) + 1);
    passed(`${role}, ${first} first: final confirmation establishes SSR session and synchronizes the existing account exactly once`);
    const replayJar = new Map();
    assert.equal(await resolveAuthCallback(final.searchParams, async () => server(replayJar)), '/login?auth=email-change-expired');
    assert.equal((await server(replayJar).auth.getUser()).data.user, null);
    assert.deepEqual(await profile(id), after);
    passed(`${role}, ${first} first: used confirmation cannot create another session or repeat synchronization`);
    const stale = await client.rpc('save_account_profile', { expected_revision: before.settings_revision, profile_fields: { full_name: 'Stale identity', phone: null, bio: null, avatar_path: null, avatar_url: null } });
    // RPC parameter names are pinned to the real function rather than accepting
    // any failure (an unknown RPC would not prove concurrency protection).
    assert.equal(stale.error?.code, 'PT409');
    passed(`${role}, ${first} first: pre-confirmation settings version is rejected through PostgREST`);
    const login = createClient(status.API_URL, status.ANON_KEY, options);
    assert.ok((await login.auth.signInWithPassword({ email: oldEmail, password })).error);
    assert.equal((await login.auth.signInWithPassword({ email: newEmail, password })).error?.code ?? null, null);
    passed(`${role}, ${first} first: old login address is rejected and the new verified address works`);
    if (role === 'provider') {
      const published = await admin.from('provider_profiles').select('email,status,display_name').eq('id', listingId).single();
      assert.equal(published.error?.code ?? null, null);
      assert.equal(published.data.email, 'approved-contact@example.invalid');
      assert.equal(published.data.status, 'active');
      const draft = await admin.from('provider_listing_changes').select('fields,state').eq('provider_profile_id', listingId).single();
      assert.equal(draft.error?.code ?? null, null);
      assert.equal(draft.data.fields.email, newEmail); assert.equal(draft.data.state, 'draft');
      assert.equal(draft.data.fields.display_name, 'Approved provider');
      const preferences = await admin.from('provider_notification_preferences').select('notification_email').eq('provider_profile_id', listingId).single();
      assert.equal(preferences.error?.code ?? null, null); assert.equal(preferences.data.notification_email, privateEmail);
      passed(`provider, ${first} first: verified listing contact is a private draft; publication and private destination remain intact`);
    }
  } finally {
    if (id) assert.equal((await admin.auth.admin.deleteUser(id)).error?.code ?? null, null);
    if (seen.size) assert.ok((await fetch(`${mailUrl}/api/v1/messages`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ IDs: [...seen] }) })).ok);
  }
}
assert.equal((await admin.auth.admin.listUsers()).data.users.length, 0, 'dedicated test stack must contain no accounts');
for (const role of ['user', 'provider']) for (const first of ['old', 'new']) await scenario(role, first);
assert.equal((await admin.auth.admin.listUsers()).data.users.length, 0);
for (const table of ['profiles', 'provider_profiles', 'provider_listing_changes', 'provider_notification_preferences']) {
  const remaining = await admin.from(table).select('*', { count: 'exact', head: true });
  assert.equal(remaining.error?.code ?? null, null); assert.equal(remaining.count, 0);
}
console.log(`${checks} real verified-email checks passed; disposable accounts and captured emails removed.`);
