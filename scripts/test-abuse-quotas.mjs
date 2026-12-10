import assert from 'node:assert/strict';
import { execFileSync, fork, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

// Real local PostgREST and separate HTTP processes, never the live app/database.
const workdir = process.argv[2];
assert.ok(workdir, 'Pass the dedicated R7 isolated workdir');
const project = 'myrealhub-r7-quotas-20261208';
const config = readFileSync(join(resolve(workdir), 'supabase/config.toml'), 'utf8');
assert.ok(config.includes('project_id = "' + project + '"'), 'Dedicated R7 project required');
assert.match(config, /\[db\.seed\][^\[]*enabled = false/);
let status;
try {
  status = JSON.parse(execFileSync(process.platform === 'win32' ? 'supabase.exe' : 'supabase',
    ['status', '--workdir', workdir, '--output', 'json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
} catch { throw new Error('Dedicated R7 local Supabase is unavailable'); }
assert.equal(status.API_URL, 'http://127.0.0.1:55721');
assert.equal(new URL(status.DB_URL).hostname, '127.0.0.1');
assert.equal(new URL(status.DB_URL).port, '55722');
const docker = process.env.R7_TEST_DOCKER ?? (process.platform === 'win32'
  ? join(process.env.LOCALAPPDATA, 'Programs/DockerDesktop/resources/bin/docker.exe') : 'docker');
const container = 'supabase_db_' + project;
const sqlArgs = ['exec', container, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose',
  '-U', 'postgres', '-d', 'postgres', '-Atc'];
const sql = statement => execFileSync(docker, [...sqlArgs, statement],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
assert.equal(sql('select count(*) from auth.users;'), '0', 'Dedicated stack must have no accounts');
assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261208020000';"), '1');
assert.equal(sql('select count(*) from app_private.abuse_quota_operations;'), '0', 'Start with no fixture usage');
assert.equal(sql("select to_regprocedure('public.r7_quota_fixture(uuid,uuid,boolean,numeric,boolean)') is null;"), 't');
const accountA = 'b5000000-0000-4000-8000-000000000001';
const accountB = 'b5000000-0000-4000-8000-000000000002';
const quoteUuid = value => { assert.match(value, /^[0-9a-f-]{36}$/); return "'" + value + "'::uuid"; };
const count = () => Number(sql("select count(*) from app_private.abuse_quota_operations where action='inquiry_create';"));
const originalRules = [['account',60,3], ['pair',3600,2], ['pair',86400,5], ['global',3600,100]];
function configure(scope, seconds, allowance) {
  assert.ok(['account','pair','global'].includes(scope));
  assert.ok(Number.isSafeInteger(seconds) && Number.isSafeInteger(allowance));
  sql("select app_private.configure_abuse_quota_allowance('inquiry_create','" + scope + "','count'," + seconds + ',' + allowance +
    ",(select revision from app_private.abuse_quota_rules where action='inquiry_create' and scope='" + scope +
    "' and metric='count' and window_seconds=" + seconds + "),'isolated R7 process fixture');");
}
const processes = new Set();
let checks = 0, fixtureInstalled = false;
const passed = label => { checks++; console.log('PASS ' + label); };
async function adapter(account) {
  const child = fork(fileURLToPath(new URL('./helpers/r7-quota-fixture-process.mjs', import.meta.url)), [], {
    stdio: ['ignore','ignore','ignore','ipc'],
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP },
  });
  processes.add(child);
  const ready = await new Promise((done, reject) => {
    const timer = setTimeout(() => reject(new Error('Fixture process did not start')), 10000);
    child.once('error', reject);
    child.once('exit', code => { if (code) reject(new Error('Fixture process exited')); });
    child.once('message', message => { clearTimeout(timer); done(message); });
    child.send({ type: 'start', api: status.API_URL, key: status.SERVICE_ROLE_KEY, account });
  });
  assert.equal(ready.type, 'ready');
  return { child, pid: ready.pid, url: 'http://127.0.0.1:' + ready.port + '/quota' };
}
async function stop(instance) {
  if (!processes.has(instance.child)) return;
  await new Promise(done => {
    const timer = setTimeout(() => instance.child.kill(), 2000);
    instance.child.once('exit', () => { clearTimeout(timer); done(); });
    instance.child.send({ type: 'stop' });
  });
  processes.delete(instance.child);
}
async function request(instance, operationId, options = {}) {
  const response = await fetch(instance.url, { method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ operationId, ...options }) });
  return { status: response.status, retryAfter: response.headers.get('retry-after'), body: await response.json() };
}
async function waitSql(statement, expected = 't') {
  for (let i = 0; i < 40; i++) { if (sql(statement) === expected) return; await delay(35); }
  throw new Error('Expected database overlap was not observed');
}
try {
  sql(`create function public.r7_quota_fixture(target_operation_id uuid,target_account uuid,
 target_changed boolean default false,target_delay_seconds numeric default 0,target_fail boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform app_private.require_abuse_server();
 if target_account not in ('b5000000-0000-4000-8000-000000000001','b5000000-0000-4000-8000-000000000002') then
  raise exception 'invalid_fixture_account' using errcode='22023';
 end if;
 result:=app_private.consume_abuse_quota('inquiry_create',pg_catalog.jsonb_build_object(
  'account',target_account::text,'pair',target_account::text||':b5000000-0000-4000-8100-000000000011'),
  target_operation_id,case when target_changed then repeat('b',64) else repeat('a',64) end);
 if target_delay_seconds>0 then perform pg_catalog.pg_sleep(least(target_delay_seconds,3)::double precision);end if;
 if target_fail then raise exception 'fixture_business_failure' using errcode='XX000';end if;
 return result;
end;$$;
alter function public.r7_quota_fixture(uuid,uuid,boolean,numeric,boolean) owner to postgres;
revoke all on function public.r7_quota_fixture(uuid,uuid,boolean,numeric,boolean) from public,anon,authenticated,service_role;
grant execute on function public.r7_quota_fixture(uuid,uuid,boolean,numeric,boolean) to service_role;
notify pgrst,'reload schema';`);
  fixtureInstalled = true;
  for (let i = 0; i < 40; i++) {
    const response = await fetch(status.API_URL + '/rest/v1/rpc/r7_quota_fixture', { method: 'POST',
      headers: { apikey: status.SERVICE_ROLE_KEY, Authorization: 'Bearer ' + status.SERVICE_ROLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_operation_id: null, target_account: accountA }) });
    const data = await response.json();
    if (data.code === '22023') break;
    assert.ok(i < 39, 'Local schema cache did not refresh'); await delay(100);
  }
  configure('pair',3600,3);
  let first = await adapter(accountA), second = await adapter(accountA);
  assert.notEqual(first.pid, second.pid); passed('two independent loopback application processes share one real local database');

  const heldId = randomUUID();
  const held = request(first, heldId, { hold: true });
  await waitSql("select exists(select 1 from pg_stat_activity where pid<>pg_backend_pid() and wait_event='PgSleep' and query like '%r7_quota_fixture%');");
  const restIds = Array.from({ length: 7 }, () => randomUUID());
  const rest = restIds.map((id,i) => request(i % 2 ? first : second, id));
  await waitSql("select exists(select 1 from pg_stat_activity where pid<>pg_backend_pid() and wait_event_type='Lock' and query like '%r7_quota_fixture%');");
  passed('database lock wait confirms genuine overlapping admission');
  const raced = await Promise.all([held,...rest]);
  assert.equal(raced.filter(r => r.status === 200 && r.body.allowed).length,3);
  assert.equal(raced.filter(r => r.status === 429).length,5);
  assert.equal(count(),3);
  for (const result of raced.filter(r => r.status === 429)) assert.equal(Number(result.retryAfter),result.body.retry_after_seconds);
  passed('eight competing requests spend exactly three allowances with retry guidance');

  await stop(second); second = await adapter(accountA);
  assert.equal((await request(second,randomUUID())).status,429);
  passed('restarting an application process does not reset its shared allowance');
  const replay = await request(second,heldId);
  assert.equal(replay.status,200); assert.equal(replay.body.replayed,true); assert.equal(count(),3);
  passed('exact retry at an exhausted quota returns the original admission without another charge');
  assert.equal((await request(first,heldId,{changed:true})).status,409); assert.equal(count(),3);
  passed('changed payload under the same operation ID conflicts');
  configure('account',60,4); configure('pair',3600,4);
  assert.equal((await request(second,randomUUID())).status,200); assert.equal(count(),4);
  configure('account',60,2);
  const before = sql("select json_agg(admitted_at order by id) from app_private.abuse_quota_operations;");
  const denied = await request(second,randomUUID()); assert.equal(denied.status,429);
  assert.equal(sql("select json_agg(admitted_at order by id) from app_private.abuse_quota_operations;"),before);
  passed('raising and lowering configuration retains existing usage and denied requests do not extend it');

  await stop(second); second = await adapter(accountB);
  const isolated = await request(second,heldId,{account:accountA});
  assert.equal(isolated.status,200); assert.equal(isolated.body.replayed,false); assert.equal(count(),5);
  assert.equal(Number(sql("select count(*) from app_private.abuse_quota_operations where namespace_subject='" + accountB + "';")),1);
  passed('operation UUIDs are account-scoped and the adapter ignores caller-selected account IDs');
  configure('global',3600,5);
  assert.equal((await request(second,randomUUID())).status,429); assert.equal(count(),5);
  passed('global allowance is shared even while another account has remaining personal capacity');

  configure('account',60,20); configure('pair',3600,20); configure('pair',86400,30); configure('global',3600,100);
  const rollbackId = randomUUID();
  assert.equal((await request(second,rollbackId,{fail:true})).status,500); assert.equal(count(),5);
  assert.equal((await request(second,rollbackId)).status,200); assert.equal(count(),6);
  passed('business failure rolls back admission and the same operation can be legitimately retried');
  const lostId = randomUUID();
  await assert.rejects(request(second,lostId,{dropResponse:true}),TypeError);
  assert.equal(count(),7);
  assert.equal((await request(first,lostId)).body.replayed,false); // Different canonical account.
  assert.equal((await request(second,lostId)).body.replayed,true);
  assert.equal(count(),8);
  passed('a lost HTTP response recovers the committed charge while another account remains independent');

  const repeatableId = randomUUID();
  const isolationSql = "begin isolation level repeatable read; set local application_name='r7-quota-isolation'; " +
    "select observed_at from app_private.abuse_quota_fences where action='inquiry_create'; select pg_sleep(1.5); " +
    "set local role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true); " +
    "select set_config('request.jwt.claim.role','service_role',true); select public.r7_quota_fixture(" +
    quoteUuid(repeatableId) + ',' + quoteUuid(accountB) + ',false,0,false); commit;';
  const isolatedProcess = spawn(docker,[...sqlArgs,isolationSql],{stdio:['ignore','pipe','pipe']});
  let isolationError = ''; isolatedProcess.stderr.on('data',chunk => { isolationError += chunk.toString(); });
  isolatedProcess.stdout.resume();
  const finishedIsolation = new Promise(done => isolatedProcess.once('exit',code=>done(code)));
  await waitSql("select exists(select 1 from pg_stat_activity where application_name='r7-quota-isolation' and wait_event='PgSleep');");
  assert.equal((await request(second,randomUUID())).status,200);
  assert.notEqual(await finishedIsolation,0); assert.match(isolationError,/40001/);
  const afterIsolation = count();
  assert.equal((await request(second,repeatableId)).status,200); assert.equal(count(),afterIsolation+1);
  passed('stale repeatable-read transaction aborts safely; a fresh transaction can retry');

  const longHeld = request(first,randomUUID(),{longHold:true});
  await waitSql("select exists(select 1 from pg_stat_activity where pid<>pg_backend_pid() and wait_event='PgSleep' and query like '%r7_quota_fixture%');");
  const timeoutCount = count();
  const timedOut = await request(second,randomUUID());
  assert.equal(timedOut.status,503); assert.equal(timedOut.body.error.code,'55P03');
  assert.equal((await longHeld).status,200); assert.equal(count(),timeoutCount+1);
  passed('bounded lock timeout fails closed without an extra charge');
  const anonymous = await fetch(status.API_URL + '/rest/v1/rpc/r7_quota_fixture',{method:'POST',
    headers:{apikey:status.ANON_KEY,Authorization:'Bearer '+status.ANON_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({target_operation_id:randomUUID(),target_account:accountA})});
  assert.ok([401,403].includes(anonymous.status));
  passed('direct anonymous RPC call cannot reach the trusted fixture bridge');
  assert.equal(sql('select count(*) from app_private.abuse_quota_fences;'),'9');
  assert.equal(sql('select count(*) from auth.users;'),'0');
  passed('concurrency tests create no accounts and no subject-specific synchronization rows');
  console.log('PASS ' + checks + ' R7 shared-store process scenarios');
} finally {
  await Promise.all([...processes].map(child => stop({child})));
  if (fixtureInstalled) {
    for (const [scope,seconds,allowance] of originalRules) configure(scope,seconds,allowance);
    sql("drop function public.r7_quota_fixture(uuid,uuid,boolean,numeric,boolean); notify pgrst,'reload schema';");
    sql("delete from app_private.abuse_quota_operations where action='inquiry_create' and namespace_subject in ('" + accountA + "','" + accountB + "');");
    assert.equal(sql('select count(*) from app_private.abuse_quota_operations;'),'0','Isolated fixture usage removed only after assertions');
    assert.equal(sql('select count(*) from app_private.abuse_quota_events;'),'0','No fixture events remain');
  }
}
