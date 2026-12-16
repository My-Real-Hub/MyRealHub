import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, expect as baseExpect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import AxeBuilder from '@axe-core/playwright';
import { REPO_ROOT, REVIEWED_SCHEMA } from './lib/data-request.mjs';
import { startReadinessPages } from './helpers/r9-public-readiness-pages.mjs';

// Only new R9 quarantine/reporting/claims boundaries. Never targets live data.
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
assert.ok([58, 59, 60, 61].includes(beforeSchema)); assert.equal(REVIEWED_SCHEMA.count, 61);
for (const table of ['auth.users', 'public.provider_profiles', 'public.contact_requests', 'public.platform_feedback',
  'storage.objects', 'app_private.inquiry_email_jobs', 'app_private.privacy_cases', 'app_private.privacy_file_jobs']) {
  assert.equal(sql(`select count(*) from ${table};`), '0', 'Empty disposable table: ' + table);
}
assert.equal(sql('select count(*) from cron.job where active;'), '0');
assert.equal(sql('select enabled from app_private.inquiry_email_dispatch_control;'), 'f');
assert.equal(sql('select enabled or account_erasure_enabled from app_private.privacy_retention_policy;'), 'f');
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = createClient(status.API_URL, status.SERVICE_ROLE_KEY, options);
const anon = createClient(status.API_URL, status.ANON_KEY, options);
const actors = [], listingIds = [], checks = [], pageErrors = [];
let pages, browser;
const pass = label => { checks.push(label); console.log('PASS ' + label); };
const expect = baseExpect.configure({ timeout: 10000 });
async function actor(role, id = randomUUID(), domain = 'example.invalid') {
  const email = `r9-c5-${randomUUID()}@${domain}`, password = randomBytes(32).toString('hex');
  const created = await service.auth.admin.createUser({ id, email, password, email_confirm: true,
    user_metadata: { role, full_name: 'Readiness fixture' } });
  assert.equal(created.error, null); actors.push(created.data.user.id); assert.equal(created.data.user.id, id);
  if (role === 'admin') sql(`update public.profiles set role='admin' where id=${q(id)};`);
  const client = createClient(status.API_URL, status.ANON_KEY, options);
  assert.equal((await client.auth.signInWithPassword({ email, password })).error, null);
  return { id, email, password, client };
}
async function rpc(client, name, args = {}) {
  const result = await client.rpc(name, args); assert.equal(result.error, null, name + ': ' + result.error?.message); return result.data;
}
const directory = join(REPO_ROOT, 'audit-artifacts/r9/checkpoint5');
await mkdir(directory, { recursive: true });
const migrationName = '20261211030000_quarantine_known_seed_provider_examples.sql';
const migration = await readFile(join(REPO_ROOT, 'supabase/migrations', migrationName), 'utf8');
const quarantineDml = migration.slice(migration.indexOf('-- Hide, do not delete:')).replace(/commit;\s*$/, '');
try {
  const seedOwner = await actor('provider', '00000000-0000-4000-8000-000000000001', 'example.com');
  const transferredOwner = await actor('provider');
  const changedIdentity = await actor('provider', '00000000-0000-4000-8000-000000000003');
  const unrelatedOwner = await actor('provider', randomUUID(), 'example.com');
  const futureSeedOwner = await actor('provider', '00000000-0000-4000-8000-000000000004', 'example.com');
  const customer = await actor('user'), administrator = await actor('admin');
  const seedId = '10000000-0000-4000-8000-000000000001';
  const transferredId = '10000000-0000-4000-8000-000000000002';
  const changedId = '10000000-0000-4000-8000-000000000003';
  const unrelatedId = randomUUID(), request = randomUUID();
  listingIds.push(seedId, transferredId, changedId, unrelatedId);
  // On reruns the guard is disabled only inside this empty, disposable fixture
  // transaction, then restored before quarantine is executed or traffic starts.
  sql(`begin;
    ${beforeSchema >= 59 ? 'alter table public.provider_profiles disable trigger provider_seed_example_publication_guard;' : ''}
    insert into public.provider_profiles(id,user_id,business_name,slug,status,license_number) values
    (${q(seedId)},${q(seedOwner.id)},'Renamed example fixture','r9-c5-example','active',null),
    (${q(transferredId)},${q(transferredOwner.id)},'Independent control provider','r9-c5-control','active','SELF-REPORTED-123'),
    (${q(changedId)},${q(changedIdentity.id)},'Changed-identity provider','r9-c5-identity','active',null),
    (${q(unrelatedId)},${q(unrelatedOwner.id)},'Northline Realty Group','r9-c5-unrelated','active',null);
    ${beforeSchema >= 59 ? 'alter table public.provider_profiles enable trigger provider_seed_example_publication_guard;' : ''}
    insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message,email_delivery_status)
    values(${q(request)},${q(seedId)},${q(customer.id)},'Consumer fixture',${q(customer.email)},'Keep sample history','HISTORY_MUST_REMAIN','pending');
    insert into app_private.inquiry_email_jobs(contact_request_id,notification_kind,provider_user_id,recipient_email,message_snapshot,state)
    values(${q(request)},'inbox_alert',${q(seedOwner.id)},${q(seedOwner.email)},'{"message":"QUEUED_FIXTURE"}','ready');
  commit;`);
  const normalBefore = sql(`select md5(string_agg(to_jsonb(p)::text,'|' order by id)) from public.provider_profiles p where id<>${q(seedId)};`);
  if (beforeSchema === 58) {
    await copyFile(join(REPO_ROOT, 'supabase/migrations', migrationName), join(workdir, 'supabase/migrations', migrationName));
    execFileSync(cli, ['migration', 'up', '--local', '--workdir', workdir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } else sql('begin;\n' + quarantineDml + '\ncommit;');
  assert.equal(Number(sql('select count(*) from supabase_migrations.schema_migrations;')), Math.max(59, beforeSchema));
  assert.equal(sql(`select status='inactive' and not accept_new_inquiries and not new_message_email_enabled from public.provider_profiles where id=${q(seedId)};`), 't');
  assert.equal(sql(`select banned_until>now() from auth.users where id=${q(seedOwner.id)};`), 't');
  assert.equal(sql(`select md5(string_agg(to_jsonb(p)::text,'|' order by id)) from public.provider_profiles p where id<>${q(seedId)};`), normalBefore);
  assert.equal(sql(`select count(*) from auth.users where id<>${q(seedOwner.id)} and banned_until>now();`), '0');
  pass('exact seed lineage is quarantined; transferred, changed-identity, same-name and same-domain controls remain untouched');

  const history = await rpc(customer.client, 'get_my_inbox_thread', { target_mode: 'consumer', target_conversation_id: request });
  assert.ok(JSON.stringify(history).includes('HISTORY_MUST_REMAIN'));
  assert.equal(sql(`select status='archived' and email_delivery_status='not_requested' from public.contact_requests where id=${q(request)};`), 't');
  assert.equal(sql(`select state='cancelled' and message_snapshot->>'message'='QUEUED_FIXTURE' from app_private.inquiry_email_jobs where contact_request_id=${q(request)};`), 't');
  assert.equal(sql(`select count(*) from public.contact_request_messages where contact_request_id=${q(request)};`), '1');
  pass('quarantine preserves readable customer inquiry/message history and cancels unsent notification work without sending or deleting it');

  assert.ok((await seedOwner.client.rpc('get_my_inbox_page', { target_mode: 'provider' })).error);
  assert.ok((await seedOwner.client.auth.signInWithPassword({ email: seedOwner.email, password: seedOwner.password })).error);
  assert.equal((await administrator.client.auth.getUser()).error, null);
  assert.equal((await transferredOwner.client.auth.getUser()).error, null);
  pass('fixture logins and protected inbox use are blocked while the independent administrator and real-account controls remain usable');

  assert.throws(() => sql(`update public.provider_profiles set status='active' where id=${q(seedId)};`), /example_listing_cannot_be_published/);
  assert.throws(() => sql(`insert into public.provider_profiles(id,user_id,business_name,slug,status) values
    ('10000000-0000-4000-8000-000000000004',${q(futureSeedOwner.id)},'Future example','r9-c5-future','active');`), /example_listing_cannot_be_published/);
  assert.equal(sql("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='app_private' and p.proname in ('is_seed_example_provider','guard_seed_example_publication') and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE'));"), '0');
  pass('existing and future examples cannot be published through direct writes; classification helpers expose no client execution');

  assert.throws(() => sql(`begin;update public.profiles set role='admin' where id=${q(seedOwner.id)};\n${quarantineDml}\nrollback;`), /sample_administrator_requires_manual_review/);
  assert.equal(sql(`select role from public.profiles where id=${q(seedOwner.id)};`), 'provider');
  pass('an unexpected administrator match stops quarantine before account changes and rolls back cleanly');

  const seed = await readFile(join(REPO_ROOT, 'supabase/seed.sql'), 'utf8');
  const providerSeed = 'insert into public.provider_profiles (' + seed.split('insert into public.provider_profiles (')[1].split('insert into public.provider_notification_preferences (')[0];
  assert.ok(sql('explain ' + providerSeed).includes('provider_profiles'));
  assert.ok(providerSeed.includes("'inactive'::public.provider_profile_status"));
  pass('updated local provider seed SQL compiles with inactive examples; no seed import or earlier migration replay was performed');

  pages = await startReadinessPages(REPO_ROOT, anon);
  browser = await chromium.launch();
  for (const [name, viewport] of [['desktop', { width: 1365, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === pages.origin && route.request().method() === 'GET' ? route.continue() : route.abort();
    });
    assert.equal((await page.goto(pages.origin + '/providers/r9-c5-control')).status(), 200);
    await expect(page.getByRole('heading', { name: 'Independent control provider', exact: true })).toBeVisible();
    const notice = page.getByRole('complementary', { name: 'About listing review' });
    await expect(notice).toContainText('does not independently verify');
    await expect(page.getByText('Licence number (provider supplied)', { exact: true })).toBeVisible();
    await expect(page.getByText('SELF-REPORTED-123', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Report a review', exact: true })).toHaveAttribute('href', '/support#report-content');
    await page.getByRole('link', { name: 'Report this listing', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Report a listing, review or message', exact: true })).toBeVisible();
    const mail = new URL(await page.getByRole('link', { name: 'Email a content report', exact: true }).getAttribute('href'));
    assert.equal(mail.pathname, 'myrealhub2026@gmail.com');
    assert.ok(mail.searchParams.get('body').includes('conversation reference'));
    assert.equal(mail.searchParams.has('cc') || mail.searchParams.has('bcc'), false);
    await expect(page.locator('body')).toContainText('follow up in the same thread');
    await page.goto(pages.origin + '/providers/r9-c5-control');
    await page.getByRole('link', { name: 'About listing review', exact: true }).click();
    await expect(page.locator('body')).toContainText('not independently verified purchases');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    pass(name + ': actual provider disclosure and report/appeal links reach the correct policy/contact information without sending email');

    await page.goto(pages.origin + '/');
    await expect(page.getByRole('complementary', { name: 'About listing review' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Renamed example fixture');
    await page.goto(pages.origin + '/search');
    await expect(page.getByRole('complementary', { name: 'About listing review' })).toBeVisible();
    await expect(page.locator('body')).toContainText('Independent control provider');
    await expect(page.locator('body')).not.toContainText('Renamed example fixture');
    assert.equal((await page.goto(pages.origin + '/providers/r9-c5-example')).status(), 404);
    pass(name + ': homepage/search omit quarantined examples and a previously shared sample profile is unavailable to an anonymous visitor');

    sql(`update public.provider_profiles set status='inactive' where id in (${[transferredId, changedId, unrelatedId].map(q).join(',')});`);
    try {
      await page.goto(pages.origin + '/');
      await expect(page.locator('body')).toContainText('No provider previews are available right now');
      await expect(page.getByText('Northline Realty Group', { exact: true })).toHaveCount(0);
      await expect(page.getByText('ClearPath Mortgage', { exact: true })).toHaveCount(0);
      await page.screenshot({ path: join(directory, name + '-empty-directory.png'), fullPage: true });
    } finally { sql(`update public.provider_profiles set status='active' where id in (${[transferredId, changedId, unrelatedId].map(q).join(',')});`); }
    await page.goto(pages.origin + '/providers/r9-c5-control');
    const accessibility = await new AxeBuilder({ page }).include('aside[aria-label="About listing review"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    assert.deepEqual(accessibility.violations.filter(v => v.impact === 'serious' || v.impact === 'critical'), []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await page.screenshot({ path: join(directory, name + '-listing-claims.png'), fullPage: true });
    pass(name + ': empty data shows an honest empty state and the new disclosure remains accessible without horizontal overflow');
    await context.close();
  }
  assert.deepEqual(pages.errors, []); assert.deepEqual(pageErrors, []);
} finally {
  if (browser) await browser.close();
  if (pages) await pages.close();
  if (listingIds.length) sql(`delete from public.provider_profiles where id in (${listingIds.map(q).join(',')});`);
  if (actors.length) {
    sql(`delete from app_private.abuse_quota_operations where namespace_subject in (${actors.map(q).join(',')});`);
    for (const id of actors) assert.equal((await service.auth.admin.deleteUser(id)).error, null);
  }
  for (const table of ['auth.users', 'public.profiles', 'public.provider_profiles', 'public.contact_requests', 'public.contact_request_messages', 'app_private.inquiry_email_jobs', 'app_private.abuse_quota_operations']) {
    assert.equal(sql(`select count(*) from ${table};`), '0', 'Fixture cleanup: ' + table);
  }
}
await writeFile(join(directory, 'isolated-quarantine-and-public-flow.json'), JSON.stringify({
  checkpoint: 'R9 checkpoint 5', date: '2026-12-11', project, schema: Math.max(59, beforeSchema),
  checks, passed: checks.length, fixturesRemaining: 0, productionWrites: false, emailsSent: false,
  browserBoundary: 'Actual page components and local anonymous database reads; explicit Next transport/session and unchanged client-control substitutes',
  oldR1ToR8SuitesRepeated: false,
}, null, 2) + '\n');
console.log(`PASS ${checks.length} new quarantine/public readiness scenarios; all synthetic records removed; no live writes or emails`);
