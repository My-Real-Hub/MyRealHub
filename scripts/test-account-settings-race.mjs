import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

// Two independent database sessions in the cleanup disposable container only.
const container = 'supabase_db_myrealhub-r2-r4-cleanup-20261126';
const docker = process.platform === 'win32' ? 'docker.exe' : 'docker';
const id = randomUUID();
const args = ['exec', '-i', container, 'psql', '-X', '-qAt', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'];
function query(sql) { return execFileSync(docker, args, { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim(); }
function start(sql) {
  const child = spawn(docker, args, { stdio: ['pipe', 'pipe', 'pipe'] });
  let output = '';
  let resolveReady;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  const timeout = setTimeout(() => resolveReady(false), 10_000);
  child.stdout.on('data', data => { output += data; if (output.includes('holds_lock')) { clearTimeout(timeout); resolveReady(true); } });
  child.stderr.on('data', data => { output += data; });
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => { clearTimeout(timeout); resolveReady(false); resolve({ code, output }); });
  });
  child.stdin.end(sql);
  return { ready, done };
}
const fields = name => JSON.stringify({ full_name: name, phone: null, bio: 'Original biography', avatar_path: null, avatar_url: null });
const session = `begin;set local role authenticated;select set_config('request.jwt.claim.sub','${id}',true);`;
const save = (revision, name) => `select public.save_account_profile(${revision},'${fields(name)}');`;
try {
  query(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values('${id}','${id}@example.test',now(),'{"full_name":"Original name","role":"user"}');`);
  const first = start(`${session}${save(1, 'First writer')}select 'holds_lock';select pg_sleep(1.5);commit;`);
  assert.equal(await first.ready, true, 'First writer must hold the lock before the second starts');
  const second = start(`${session}${save(1, 'Outdated writer')}commit;`);
  const [winner, loser] = await Promise.all([first.done, second.done]);
  assert.equal(winner.code, 0);
  assert.notEqual(loser.code, 0);
  assert.ok(loser.output.includes('PT409'), 'Stale simultaneous writer must receive the conflict code');
  assert.equal(query(`select full_name||':'||settings_revision from public.profiles where id='${id}';`), 'First writer:2');
  assert.equal(query(`select raw_user_meta_data->>'full_name' from auth.users where id='${id}';`), 'First writer');
  console.log('PASS concurrent stale writer cannot overwrite committed profile or Auth metadata');

  const rollingBack = start(`${session}${save(2, 'Rolled back writer')}select 'holds_lock';select pg_sleep(1.5);rollback;`);
  assert.equal(await rollingBack.ready, true);
  const waiting = start(`${session}${save(2, 'Waiting writer')}commit;`);
  const [rolled, saved] = await Promise.all([rollingBack.done, waiting.done]);
  assert.equal(rolled.code, 0);
  assert.equal(saved.code, 0, 'Waiting writer may save after the first transaction rolls back');
  assert.equal(query(`select full_name||':'||settings_revision from public.profiles where id='${id}';`), 'Waiting writer:3');
  assert.equal(query(`select raw_user_meta_data->>'full_name' from auth.users where id='${id}';`), 'Waiting writer');
  console.log('PASS waiting writer saves consistently after an overlapping transaction rolls back');
} finally {
  query(`delete from auth.users where id='${id}';`);
  assert.equal(query(`select count(*) from public.profiles where id='${id}';`), '0');
}
console.log('2 real concurrency checks passed; disposable fixture removed.');
