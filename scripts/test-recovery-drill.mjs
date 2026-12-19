// GitHub-hosted disposable stack only. No user-selected URL, dump, key or file path.
import { spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createClient } from '@supabase/supabase-js';
import { REPO_ROOT, verifyMigrationFiles } from './lib/data-request.mjs';
import { assertDisposable, buckets, checkFixture, digest, drillRequestOptions, part, withDrillArchive } from './lib/recovery-drill.mjs';

let stage = 'local target checks';
function requirePass(condition) {
  if (!condition) throw new Error('Recovery check failed');
}
function run(command, args, input) {
  // Suppress CLI credentials, SQL, connection strings and SDK errors in CI.
  const r = spawnSync(command, args, { cwd: REPO_ROOT, input, timeout: 240_000,
    maxBuffer: 16 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] });
  requirePass(r.status === 0);
  return r.stdout;
}
const supabase = (...args) => run(process.execPath, [
  join(REPO_ROOT, 'node_modules/supabase/dist/supabase.js'), ...args,
]);
const temp = join(REPO_ROOT, 'supabase/.temp');
function requireRunner() {
  requirePass(process.env.GITHUB_ACTIONS === 'true' && process.env.DRILL_RUNNER === 'github-hosted'
    && /^17\.\d+\.\d+\.\d+$/.test(process.env.CI_POSTGRES_TAG)
    && process.platform === 'linux' && !process.env.DOCKER_HOST && !process.env.DOCKER_CONTEXT
    && !existsSync(join(temp, 'project-ref')) && !existsSync(join(REPO_ROOT, '.env.local'))
    && run('docker', ['context', 'show']).toString().trim() === 'default');
}
function stack() {
  requireRunner();
  const status = JSON.parse(supabase('status', '--output', 'json'));
  const project = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8')
    .match(/^project_id\s*=\s*"([^"]+)"/m)?.[1];
  assertDisposable({ ci: process.env.GITHUB_ACTIONS, runner: process.env.DRILL_RUNNER,
    linked: existsSync(join(temp, 'project-ref')), project, url: status.API_URL, db: status.DB_URL,
    dockerHost: process.env.DOCKER_HOST, dockerContext: process.env.DOCKER_CONTEXT });
  const id = run('docker', ['inspect', '--type', 'container', '--format', '{{.Id}}',
    'supabase_db_' + project]).toString().trim();
  requirePass(/^[0-9a-f]{64}$/.test(id));
  const exec = (args, input) => run('docker', ['exec', '-i', id, ...args], input);
  const sql = input => exec(['psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], input).toString().trim();
  const client = key => createClient(status.API_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (url, init) => {
      requirePass(new URL(url instanceof Request ? url.url : url).origin === 'http://127.0.0.1:54321');
      return fetch(url, drillRequestOptions(init));
    } },
  });
  return { id, sql, exec, admin: client(status.SERVICE_ROLE_KEY), anonymous: client(status.ANON_KEY) };
}

function checkIsolation(db) {
  requirePass(db.sql([
    "select current_database()='postgres' and current_setting('server_version_num')::int/10000=17",
    "and not exists(select from cron.job where active)",
    "and not exists(select from net.http_request_queue)",
    "and not exists(select from vault.secrets)",
    "and (select not enabled from app_private.inquiry_email_dispatch_control where singleton)",
    "and (select not enabled and not account_erasure_enabled from app_private.privacy_retention_policy where singleton)",
    "and not exists(select from app_private.inquiry_email_jobs)",
    "and to_regprocedure('public.get_operations_health()') is not null",
    "and (select count(*)=2 from storage.buckets where (id='feedback-screenshots' and not public)",
    "or (id='provider-profile-images' and public));",
  ].join(' ')) === 't');
}
function emptyStack(db) {
  checkIsolation(db);
  requirePass(db.sql('select not exists(select from auth.users) and not exists(select from auth.identities) ' +
    'and not exists(select from public.profiles) and not exists(select from app_private.privacy_holds) ' +
    'and not exists(select from storage.objects);') === 't');
}
async function upload(client, bucket, path, bytes) {
  const result = await client.storage.from(bucket).upload(path, bytes, { contentType: 'image/png', upsert: false });
  requirePass(!result.error && result.data.path === path);
}
async function download(client, bucket, path) {
  const result = await client.storage.from(bucket).download(path);
  requirePass(!result.error && result.data);
  return Buffer.from(await result.data.arrayBuffer());
}

// Simulate an authenticator for the just-created disposable factor only.
// Never accept a key from disk, an argument, or the environment.
async function testAdministrator(target, uid, email, password) {
  stage = 'disposable administrator password-only denial';
  requireRunner();
  requirePass(stack().id === target.id);
  const client = target.anonymous;
  const check = async expected => {
    const status = await client.rpc('admin_session_verified');
    requirePass(!status.error && status.data === expected);
    const dashboard = await client.rpc('get_admin_platform_growth_counts');
    requirePass(expected ? !dashboard.error : dashboard.error?.code === '42501');
  };
  target.sql("update public.profiles set role='admin' where id='" + uid + "';");
  await check(false);
  stage = 'disposable administrator enrollment';
  const enrollment = await client.auth.mfa.enroll({ factorType: 'totp', issuer: 'MyRealHub' });
  requirePass(!enrollment.error && enrollment.data?.totp?.secret);
  const { id, totp } = enrollment.data;
  const bits = [...totp.secret.replace(/=+$/, '')].map(letter => {
    const i = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter);
    requirePass(i >= 0);
    return i.toString(2).padStart(5, '0');
  }).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map(byte => Number.parseInt(byte, 2)));
  async function verify() {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const mac = createHmac('sha1', key).update(counter).digest();
    const code = String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
    const result = await client.auth.mfa.challengeAndVerify({ factorId: id, code });
    requirePass(!result.error && result.data.user.id === uid);
    await check(true);
  }
  await verify();
  stage = 'fresh password session requires a new code';
  requirePass(!(await client.auth.signOut({ scope: 'local' })).error);
  requirePass(!(await client.auth.signInWithPassword({ email, password })).error);
  await check(false);
  const factors = await client.auth.mfa.listFactors();
  requirePass(!factors.error && factors.data.totp.some(factor => factor.id === id));
  // Wait for the next authenticator interval to avoid reusing a code.
  await delay(31000 - Date.now() % 30000);
  stage = 'disposable administrator second sign-in';
  await verify();
  key.fill(0);
  checkIsolation(target);
  console.log('Synthetic admin MFA passed: enrollment, fresh sign-in, password-only denial and verified access');
}

async function drill() {
  requireRunner();
  await verifyMigrationFiles();
  const source = stack();
  emptyStack(source);
  stage = 'synthetic Auth, profile and hold';
  const email = 'recovery-drill@example.invalid';
  const password = randomBytes(32).toString('hex') + 'Aa1!';
  const created = await source.admin.auth.admin.createUser({ email, password, email_confirm: true,
    user_metadata: { full_name: 'Synthetic recovery fixture' } });
  const uid = created.data.user?.id;
  requirePass(!created.error && /^[a-f0-9-]{36}$/.test(uid));
  const paths = [uid + '/avatar.png', uid + '/held.png', uid + '/excluded.png'];
  const refs = paths.map((path, i) => buckets[i === 1 ? 1 : 0] + '/' + path);
  source.sql("insert into app_private.privacy_holds(bucket_id,object_path,evidence_reference,review_at) " +
    "values('feedback-screenshots','" + paths[1] + "','R10_drill',now()+interval '1 day');");
  stage = 'Storage upload and independent download';
  // Distinct single-pixel PNGs make an accidental path swap observable.
  const images = [
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGPQ+g8AAVYBKrPZNFwAAAAASUVORK5CYII=',
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGMo+g8AAeYBcj+5HHUAAAAASUVORK5CYII=',
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGN49B8AAsYB4uOB7D8AAAAASUVORK5CYII=',
  ].map(value => Buffer.from(value, 'base64'));
  const objects = [];
  const started = Date.now();
  for (const [i, path] of paths.entries()) {
    const png = images[i];
    const bucket = buckets[i === 1 ? 1 : 0];
    await upload(source.admin, bucket, path, png);
    const bytes = await download(source.admin, bucket, path);
    requirePass(bytes.equals(png));
    objects.push({ bucket, path, type: 'image/png', data: part(bytes) });
  }
  stage = 'logical database backup';
  source.sql("update public.profiles set avatar_path='" + paths[0] + "' where id='" + uid + "';");
  const database = source.exec(['pg_dump', '-U', 'postgres', '-d', 'postgres', '--data-only',
    '--no-owner', '--no-privileges', '--strict-names', '--table=auth.users', '--table=auth.identities',
    '--table=public.profiles', '--table=app_private.privacy_holds']);
  for (const table of ['auth.users','auth.identities','public.profiles','app_private.privacy_holds']) {
    requirePass(database.includes('COPY ' + table + ' '));
  }
  stage = 'encrypted archive';
  await withDrillArchive({ format: 'myrealhub-synthetic-1', sourceId: source.id, database: part(database), objects }, async read => {
    // A newer disposition is independent of the old backup. Never replay the excluded file.
    const ledger = { held: [refs[1]], excluded: [refs[2]] };
    const start = performance.now();
    stage = 'fresh isolated stack';
    requireRunner();
    requirePass(stack().id === source.id);
    checkIsolation(source);
    supabase('stop', '--no-backup');
    requirePass(!existsSync(join(temp, 'project-ref')));
    mkdirSync(temp, { recursive: true });
    writeFileSync(join(temp, 'postgres-version'), process.env.CI_POSTGRES_TAG);
    requireRunner();
    supabase('start');
    const target = stack();
    requirePass(target.id !== source.id);
    emptyStack(target);
    stage = 'archive integrity and disposition gate';
    const backup = checkFixture(read(), source.id, refs, ledger);
    requirePass(backup.objects.length === 2 && digest(backup.database) === digest(database));
    stage = 'atomic data restore';
    // Only this in-process fixture, with its checked digest. Never restore DDL,
    // operational controls, Cron, Vault, tokens, grants or Storage tables here.
    target.sql(Buffer.concat([Buffer.from('BEGIN;\nSET LOCAL session_replication_role = replica;\n'),
      backup.database, Buffer.from('\nCOMMIT;\n')]));
    checkIsolation(target);
    stage = 'restored database checks';
    requirePass(target.sql("select (select count(*)=1 from auth.users where id='" + uid + "') " +
      "and (select count(*)=1 from auth.identities where user_id='" + uid + "') " +
      "and (select count(*)=1 from public.profiles where id='" + uid + "' and role='user') " +
      "and (select count(*)=1 from app_private.privacy_holds where bucket_id='feedback-screenshots' " +
      "and object_path='" + paths[1] + "' and released_at is null);") === 't');
    for (const item of backup.objects) {
      const kind = item.bucket === buckets[0] ? 'public image' : 'held screenshot';
      stage = 'verify archived ' + kind;
      const original = images[paths.indexOf(item.path)];
      requirePass(item.bytes.equals(original));
      stage = 'upload restored ' + kind;
      await upload(target.admin, item.bucket, item.path, item.bytes);
      stage = 'download restored ' + kind;
      requirePass((await download(target.admin, item.bucket, item.path)).equals(original));
    }
    stage = 'verify restored Storage inventory and exclusion';
    requirePass(target.sql("select count(*)=2 and count(*) filter(where name='" + paths[2] + "')=0 from storage.objects;") === 't');
    stage = 'anonymous denial and public image';
    const denied = await target.anonymous.storage.from(buckets[1]).download(paths[1]);
    requirePass(denied.error && !denied.data);
    const publicFile = target.anonymous.storage.from(buckets[0]).getPublicUrl(paths[0]).data.publicUrl;
    requirePass(new URL(publicFile).origin === 'http://127.0.0.1:54321');
    const image = await fetch(publicFile, drillRequestOptions());
    requirePass(image.ok && Buffer.from(await image.arrayBuffer()).equals(images[0]));
    stage = 'restored account login and owner access';
    const login = await target.anonymous.auth.signInWithPassword({ email, password });
    requirePass(!login.error && login.data.user?.id === uid);
    const profile = await target.anonymous.from('profiles').select('id,full_name,avatar_path').eq('id', uid).single();
    requirePass(!profile.error && profile.data.full_name === 'Synthetic recovery fixture'
      && profile.data.avatar_path === paths[0]);
    requirePass((await download(target.anonymous, buckets[1], paths[1])).equals(images[1]));
    stage = 'post-restore isolation';
    checkIsolation(target);
    const elapsed = Math.ceil((performance.now() - start) / 1000);
    requirePass(elapsed <= 4 * 3600);
    console.log(JSON.stringify({ synthetic: true, restoreSeconds: elapsed,
      fixtureAgeAtRestoreSeconds: Math.ceil((Date.now() - started) / 1000),
      verifiedTables: 4, filesVerified: 2, excluded: 1, login: true, privateAccessChecked: true, isolated: true }));
    await testAdministrator(target, uid, email, password);
  });
}

try {
  await drill();
} catch {
  console.error('Synthetic recovery drill stopped during ' + stage);
  process.exitCode = 1;
}
