import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';

// Real Auth + captured emails + the actual app callback resolver, without
// navigating to app pages, accessing a browser, or using owner credentials.
const workdir = process.argv[2];
const legacy = process.argv.includes('--legacy');
if (!workdir) throw new Error('Pass the disposable Supabase workdir');
let status;
try {
  status = JSON.parse(execFileSync(process.platform === 'win32' ? 'supabase.exe' : 'supabase',
    ['status', '--workdir', workdir, '--output', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
} catch { throw new Error('Start the disposable Supabase stack before this test'); }
assert.equal(status.API_URL, 'http://127.0.0.1:55421');
assert.equal(new URL(status.DB_URL).port, '55422');
const mailUrl = status.MAILPIT_URL || status.INBUCKET_URL;
assert.equal(new URL(mailUrl).hostname, '127.0.0.1');
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const root = fileURLToPath(new URL('../', import.meta.url));
const built = await build({ entryPoints: [root + 'lib/auth/callback.ts'], bundle: true, write: false, platform: 'node', format: 'cjs' });
const compiled = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(compiled, compiled.exports, createRequire(import.meta.url));
const { resolveAuthCallback } = compiled.exports;
let checks = 0;
function passed(name) { checks++; console.log(`PASS ${name}`); }
function server(jar) {
  return createServerClient(status.API_URL, status.ANON_KEY, { cookies: {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: values => { for (const { name, value } of values) { if (value) jar.set(name, value); else jar.delete(name); } },
  } });
}
async function mail(email, seen) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const messages = await (await fetch(`${mailUrl}/api/v1/messages`)).json();
    for (const item of messages.messages || []) {
      if (seen.has(item.ID) || !item.To?.some(to => to.Address === email)) continue;
      seen.add(item.ID);
      const detail = await (await fetch(`${mailUrl}/api/v1/message/${item.ID}`)).json();
      const match = (detail.HTML || '').match(/<a\b[^>]*href=["']([^"']+)["']/i);
      if (match) return new URL(match[1].replaceAll('&amp;', '&'));
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Email did not arrive in the isolated mailbox');
}
async function scenario(role, resend) {
  const email = `callback-${Date.now()}-${randomBytes(4).toString('hex')}@example.test`;
  const password = randomBytes(24).toString('base64url');
  const jar = new Map();
  const client = server(jar);
  const seen = new Set();
  let id;
  const destinationPath = role === 'user' && !resend ? '/dashboard/saved' : role === 'provider' ? '/provider/dashboard' : '/dashboard';
  const requestedCallback = 'http://localhost:3000/auth/callback' + (role === 'user' && !resend ? '?next=%2Fdashboard%2Fsaved' : '');
  try {
    const signup = await client.auth.signUp({ email, password, options: { data: { full_name: 'Disposable callback account', role }, emailRedirectTo: requestedCallback } });
    assert.equal(signup.error, null, 'Public signup must succeed');
    id = signup.data.user?.id;
    assert.ok(id);
    assert.equal(signup.data.session, null);
    let link = await mail(email, seen);
    if (resend) {
      await new Promise(resolve => setTimeout(resolve, 1200));
      const sent = await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: 'http://localhost:3000/auth/callback' } });
      assert.equal(sent.error, null, 'Resend must succeed');
      link = await mail(email, seen);
    }
    if (legacy) {
      assert.equal(link.origin, status.API_URL);
      const response = await fetch(link, { redirect: 'manual' });
      link = new URL(response.headers.get('location'));
      // Only inspect the redirect URL in memory; never request the app origin.
    } else {
      assert.equal(link.origin, 'http://localhost:3000');
      assert.equal(link.pathname, '/auth/confirm');
      assert.equal(link.searchParams.get('type'), 'signup');
      assert.ok(link.searchParams.get('token_hash'));
      const before = await admin.auth.admin.getUserById(id);
      assert.equal(Boolean(before.data.user?.email_confirmed_at), false);
      jar.clear(); // Fixed token-hash verification also works without signup's verifier.
    }
    const destination = await resolveAuthCallback(link.searchParams, async () => server(jar));
    if (legacy && resend) {
      assert.ok(new URLSearchParams(link.hash.slice(1)).has('access_token'));
      assert.equal(destination, '/login?auth=confirmation-expired');
      const account = await admin.auth.admin.getUserById(id);
      assert.ok(account.data.user?.email_confirmed_at);
      passed('reproduced legacy resend defect: Auth confirms account, SSR callback rejects browser-only session');
      return;
    }
    assert.equal(destination, destinationPath);
    const authenticated = await server(jar).auth.getUser();
    assert.equal(authenticated.error, null);
    assert.equal(authenticated.data.user?.id, id);
    passed(`${role} ${resend ? 'resent' : 'initial'} link establishes a real SSR session and selects its dashboard`);
    if (!legacy) {
      const reused = await resolveAuthCallback(link.searchParams, async () => server(new Map()));
      assert.equal(reused, '/login?auth=confirmation-expired');
      passed(`${role} ${resend ? 'resent' : 'initial'} link cannot be reused to establish another session`);
    }
  } finally {
    if (id) {
      assert.equal((await admin.auth.admin.deleteUser(id)).error, null);
      const remaining = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('id', id);
      assert.equal(remaining.count, 0);
    }
    if (seen.size) {
      const removed = await fetch(`${mailUrl}/api/v1/messages`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ IDs: [...seen] }) });
      assert.ok(removed.ok);
    }
  }
}
for (const role of legacy ? ['user'] : ['user', 'provider']) {
  for (const resend of [false, true]) await scenario(role, resend);
}
console.log(`${checks} ${legacy ? 'legacy diagnostic' : 'fixed confirmation callback'} checks passed; disposable fixtures removed.`);
