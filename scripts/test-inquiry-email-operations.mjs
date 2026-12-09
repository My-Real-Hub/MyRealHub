import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Called only by the strictly guarded, seed-free R6 worker integration harness.
// The pg_net adapter is temporarily directed to this computer's fixture handler.
// It still uses real pg_net, HMAC verification, Auth/PostgREST and loopback SMTP.
export async function runInquiryEmailOperations(context) {
  const { sql, quote, docker, project, admin, actors, post, runtimeEnv, secret, privateAddress,
    providerId, smtpModes, wire, inquiry, job, invoke, passed, nonces, anonymous } = context;
  assert.equal(project, 'myrealhub-r6-idempotency-20261203');
  assert.equal(sql("select count(*) from vault.secrets where name='myrealhub_inquiry_worker_signing_key';"), '0');
  assert.equal(sql('select enabled from app_private.inquiry_email_dispatch_control;'), 'f');
  assert.equal(sql("select active from cron.job where jobname='myrealhub-inquiry-email-dispatch';"), 'f');
  assert.equal(sql('select count(*) from app_private.inquiry_email_dispatch_events;'), '0');
  const originalAdapter = sql("select pg_get_functiondef('app_private.post_inquiry_email_dispatch(jsonb)'::regprocedure);");
  const originalControl = JSON.parse(sql('select row_to_json(c) from app_private.inquiry_email_dispatch_control c;'));
  const privileges = JSON.parse(sql("select json_agg(json_build_object('role',r,'table_insert',has_table_privilege(r,'public.contact_requests','INSERT')," +
    "'columns',(select json_agg(attname) from pg_attribute where attrelid='public.contact_requests'::regclass and attnum>0 and not attisdropped " +
    "and has_column_privilege(r,'public.contact_requests',attname,'INSERT')))) from unnest(array['anon','authenticated']) r;"));
  const sensitiveSql = statement => {
    try {
      return execFileSync(docker, ['exec','-i','supabase_db_'+project,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-Atf','-'],
        {input:statement,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
    } catch { throw new Error('Isolated private fixture operation failed'); }
  };
  const rpc = (client,name,args={})=>client.rpc(name,args);
  const expected = row => ({
    target_request_id:row.contact_request_id,target_expected_job_id:row.id,target_expected_revision:String(row.revision),
    target_expected_request_updated_at:null,target_operation_id:randomUUID(),target_resolution:'definite_failure',
  });
  const sockets = new Set(), requests = [];
  let vaultId, serverStarted = false, recoverySession;
  const http = createServer(async (incoming,outgoing)=>{
    const chunks=[];for await (const chunk of incoming)chunks.push(chunk);
    const body=Buffer.concat(chunks).toString('utf8');
    const headers=new Headers();
    for(const [key,value] of Object.entries(incoming.headers))if(typeof value==='string')headers.set(key,value);
    requests.push({headers:Object.fromEntries(headers),body});
    try {
      const response=await post(new Request('http://host.docker.internal'+incoming.url,{method:incoming.method,headers,body}));
      outgoing.writeHead(response.status,Object.fromEntries(response.headers));
      outgoing.end(await response.text());
    } catch {outgoing.writeHead(500);outgoing.end('{"status":"fixture_failed"}');}
  });
  http.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));});
  async function waitFor(predicate) {
    const deadline=Date.now()+12000;
    while(Date.now()<deadline){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,100));}
    throw new Error('Timed out waiting for isolated signed dispatch');
  }
  function latestEvent() {
    return JSON.parse(sql("select coalesce((select row_to_json(e) from app_private.inquiry_email_dispatch_events e order by enqueued_at desc limit 1),'null'::json);"));
  }
  async function dispatch(status) {
    const before=requests.length;
    assert.equal(JSON.parse(sql('select app_private.dispatch_inquiry_email_jobs();')).status,'enqueued');
    const event=latestEvent();nonces.add(event.nonce);
    await waitFor(()=>requests.length>before);
    await waitFor(()=>sql('select count(*) from net._http_response where id='+event.request_id+';')==='1');
    sql('select app_private.refresh_inquiry_email_dispatch_health();');
    const saved=latestEvent();assert.equal(saved.http_status,status);
    return saved;
  }
  try {
    for(const actor of [actors.customer,actors.provider,actors.missingProfile,{client:anonymous},{client:admin}]) {
      assert.equal((await rpc(actor.client,'get_admin_inquiry_email_operations')).error?.code,'42501');
      assert.equal((await rpc(actor.client,'pause_inquiry_email_dispatch',{target_expected_revision:'1'})).error?.code,'42501');
      assert.equal((await rpc(actor.client,'recover_inquiry_email_notification',{
        target_request_id:randomUUID(),target_expected_job_id:null,target_expected_revision:null,
        target_expected_request_updated_at:null,target_operation_id:randomUUID(),target_resolution:'definite_failure',
      })).error?.code,'42501');
    }
    passed('real API customer/provider/missing-profile/anonymous/service callers cannot read, recover or pause administrator operations');
    let id=await inquiry();smtpModes.push('permanent');await invoke();
    const previous=job(id),args=expected(previous);
    const summary=await rpc(actors.administrator.client,'get_admin_inquiry_email_operations');
    assert.equal(summary.error,null);assert.ok(summary.data.jobs.some(row=>row.job_id===previous.id));
    const projection=JSON.stringify(summary.data);
    assert.ok(!projection.includes(privateAddress));assert.ok(!projection.includes(secret));
    for(const field of ['recipient_email','raw_base64','lease_token','idempotency_key','sender_email','message_snapshot'])assert.ok(!projection.includes(field));
    passed('administrator projection reports failures while withholding private destinations, raw MIME, content and worker credentials');
    const competing=await Promise.all([
      rpc(actors.administrator.client,'recover_inquiry_email_notification',args),
      rpc(actors.administrator.client,'recover_inquiry_email_notification',{...args,target_operation_id:randomUUID()}),
    ]);
    assert.equal(competing.filter(result=>!result.error).length,1);
    assert.equal(competing.find(result=>result.error)?.error.code,'PT409');
    const winningIndex=competing[0].error?1:0;
    // Use the recorded operation for exact replay, regardless of which admin won.
    const recovery=JSON.parse(sql('select row_to_json(r) from app_private.inquiry_email_recoveries r where contact_request_id='+quote(id)+';'));
    const replay=await rpc(actors.administrator.client,'recover_inquiry_email_notification',{...args,target_operation_id:recovery.operation_id});
    assert.equal(replay.error,null);assert.equal(replay.data.already_requested,true);
    assert.equal(replay.data.job_id,competing[winningIndex].data.job_id);
    assert.equal(sql('select count(*) from app_private.inquiry_email_jobs where contact_request_id='+quote(id)+';'),'2');
    assert.equal(sql('select count(*) from public.contact_requests where id='+quote(id)+';'),'1');
    assert.equal(sql('select count(*) from public.contact_request_messages where contact_request_id='+quote(id)+';'),'1');
    assert.equal(sql('select count(*) from app_private.inquiry_email_recoveries where contact_request_id='+quote(id)+';'),'1');
    passed('concurrent real administrator recovery and exact response retry create one new delivery generation and no duplicate inquiry/message');
    await invoke();assert.equal(sql('select state from app_private.inquiry_email_jobs where id='+quote(replay.data.job_id)+';'),'sent');
    const sentRetry=await rpc(actors.administrator.client,'recover_inquiry_email_notification',{
      ...args,target_expected_job_id:replay.data.job_id,target_expected_revision:sql('select revision from app_private.inquiry_email_jobs where id='+quote(replay.data.job_id)+';'),
      target_operation_id:randomUUID(),target_resolution:'confirmed_not_delivered',
    });
    assert.ok(sentRetry.error);
    passed('a recovered notification completes through the real worker/SMTP path and cannot be recovered after acceptance');

    // Start the bounded fixture endpoint, then temporarily point only the local
    // adapter to host.docker.internal so Docker pg_net can reach this handler.
    await new Promise((done,reject)=>{http.once('error',reject);http.listen(0,'0.0.0.0',done);});
    serverStarted=true;
    const fixturePort=http.address().port;
    sql("create or replace function app_private.post_inquiry_email_dispatch(target_headers jsonb) returns bigint language sql security invoker set search_path='' as $$"+
      "select net.http_post(url:='http://host.docker.internal:"+fixturePort+"/api/internal/inquiry-email-worker',body:='{}'::jsonb,headers:=target_headers,timeout_milliseconds:=55000);$$;");
    sensitiveSql(readFileSync(new URL('../supabase/rollout/20261204050000_contract_inquiry_creation.sql',import.meta.url),'utf8'));
    vaultId=sensitiveSql('select vault.create_secret('+quote(secret)+",'myrealhub_inquiry_worker_signing_key','Disposable isolated integration fixture');");
    sql("begin;select app_private.set_inquiry_email_dispatch_enabled(true);select cron.alter_job((select jobid from cron.job where jobname='myrealhub-inquiry-email-dispatch'),active:=false);commit;");
    assert.equal(sql("select active from cron.job where jobname='myrealhub-inquiry-email-dispatch';"),'f');
    assert.equal(JSON.parse(sql('select app_private.dispatch_inquiry_email_jobs();')).status,'idle');
    assert.equal(requests.length,0);
    passed('completed contract and matching Vault key permit local dispatch while idle queues produce no HTTP request');
    id=await inquiry();const beforeWire=wire.length;
    const event=await dispatch(200);
    assert.equal(job(id).state,'sent');assert.equal(wire.length,beforeWire+1);
    assert.ok(event.worker_seen_at);assert.equal(event.error_code,null);
    const received=requests.at(-1),headers=received.headers;
    assert.equal(received.body,'{}');
    const canonical=['POST','/api/internal/inquiry-email-worker',headers['x-myrealhub-worker-timestamp'],headers['x-myrealhub-worker-nonce'],'{}'].join('\n');
    assert.equal(headers['x-myrealhub-worker-signature'],createHmac('sha256',secret).update(canonical).digest('hex'));
    assert.ok(!JSON.stringify(received).includes(secret));assert.ok(!headers.authorization);
    const queue=JSON.parse(sql('select coalesce((select row_to_json(q) from net.http_request_queue q where id='+event.request_id+"),'null'::json);"));
    assert.equal(queue,null);
    passed('real pg_net dispatch reaches the signed handler, consumes a durable nonce, sends local SMTP and records corroborated HTTP/worker health');
    const replayResponse=await post(new Request('http://127.0.0.1/api/internal/inquiry-email-worker',{method:'POST',body:'{}',headers}));
    assert.equal(replayResponse.status,200);assert.equal((await replayResponse.json()).status,'replayed');
    assert.equal(wire.length,beforeWire+1);
    passed('replaying the actual database-signed request cannot send another notification');
    id=await inquiry();runtimeEnv.INQUIRY_EMAIL_WORKER_ENABLED='false';
    const refused=await dispatch(503);
    assert.equal(refused.error_code,'dispatch_http_failed');assert.equal(refused.worker_seen_at,null);
    assert.equal(job(id).state,'ready');assert.equal(wire.length,beforeWire+1);
    runtimeEnv.INQUIRY_EMAIL_WORKER_ENABLED='true';
    passed('disabled deployed handler is observable as HTTP failure and leaves the inquiry/job saved for later dispatch');
    const legacyInput={
      provider_profile_id:providerId,sender_user_id:actors.customer.id,sender_name:'Disposable customer',
      sender_email:'reply@example.invalid',subject:'Earlier isolated inquiry',message:'Earlier fixture message',
      delivery_method:'email',email_delivery_status:'pending',
    };
    assert.equal((await actors.customer.client.from('contact_requests').insert(legacyInput)).error?.code,'42501');
    passed('final contract rejects an old client direct INSERT while the new authenticated inquiry RPC remains available');
    const legacy=await admin.from('contact_requests').insert(legacyInput).select('id,updated_at').single();
    assert.equal(legacy.error,null);
    sql("update app_private.inquiry_email_dispatch_control set contract_applied_at=clock_timestamp()-interval '31 minutes';");
    const legacyArgs={
      target_request_id:legacy.data.id,target_expected_job_id:null,target_expected_revision:null,
      target_expected_request_updated_at:legacy.data.updated_at,target_operation_id:randomUUID(),target_resolution:'confirmed_not_delivered',
    };
    recoverySession=spawn(docker,['exec','-i','supabase_db_'+project,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-Atf','-'],
      {stdio:['pipe','pipe','pipe']});
    recoverySession.stdout.resume();recoverySession.stderr.resume();
    let recoveryExit;
    const exited=new Promise((done,reject)=>{
      recoverySession.once('error',()=>reject(new Error('Isolated recovery session could not start')));
      recoverySession.once('exit',code=>{recoveryExit=code;done(code);});
    });
    recoverySession.stdin.write("set application_name='r6_legacy_recovery_fixture';begin;set local role authenticated;"+
      "select set_config('request.jwt.claims',"+quote(JSON.stringify({role:'authenticated',sub:actors.administrator.id}))+ ",true);"+
      "select public.recover_inquiry_email_notification("+quote(legacy.data.id)+"::uuid,null,null,"+quote(legacy.data.updated_at)+
      "::timestamptz,"+quote(legacyArgs.target_operation_id)+"::uuid,'confirmed_not_delivered');\n");
    await waitFor(()=>recoveryExit!==undefined||sql("select count(*) from pg_stat_activity where application_name='r6_legacy_recovery_fixture' and state='idle in transaction';")==='1');
    assert.equal(recoveryExit,undefined);
    const oldAcknowledgement=admin.rpc('record_contact_request_email_delivery',{
      target_contact_request_id:legacy.data.id,target_email_delivery_status:'sent',
    }).then(result=>result);
    await waitFor(()=>sql("select count(*) from pg_stat_activity where application_name<>'r6_legacy_recovery_fixture' and wait_event_type='Lock' and query ilike '%record_contact_request_email_delivery%';")!=='0');
    recoverySession.stdin.end('commit;\n');
    assert.equal(await exited,0);recoverySession=undefined;
    const blocked=await oldAcknowledgement;
    assert.equal(blocked.error?.code,'42501');
    assert.equal(sql('select email_delivery_status from public.contact_requests where id='+quote(legacy.data.id)+';'),'pending');
    assert.equal(sql('select count(*) from app_private.inquiry_email_jobs where contact_request_id='+quote(legacy.data.id)+';'),'1');
    const adoptedReplay=await rpc(actors.administrator.client,'recover_inquiry_email_notification',legacyArgs);
    assert.equal(adoptedReplay.error,null);assert.equal(adoptedReplay.data.already_requested,true);
    passed('a real old service acknowledgement blocked behind legacy adoption sees the committed queue fence and cannot mark the new generation sent');
    const controls=await rpc(actors.administrator.client,'get_admin_inquiry_email_operations');
    const paused=await rpc(actors.administrator.client,'pause_inquiry_email_dispatch',{target_expected_revision:controls.data.dispatch.revision});
    assert.equal(paused.error,null);assert.equal(paused.data.enabled,false);
    const count=requests.length;
    assert.equal(JSON.parse(sql('select app_private.dispatch_inquiry_email_jobs();')).status,'disabled');
    assert.equal(requests.length,count);assert.equal(job(id).state,'ready');
    passed('administrator pause stops new signed requests while retaining saved pending work');
  } finally {
    if(recoverySession && recoverySession.exitCode===null){
      const stopped=new Promise(done=>recoverySession.once('exit',done));
      recoverySession.stdin.end('rollback;\n');
      await stopped;
    }
    runtimeEnv.INQUIRY_EMAIL_WORKER_ENABLED='true';
    sql("select app_private.set_inquiry_email_dispatch_enabled(false);");
    sql(originalAdapter);
    if(vaultId)sensitiveSql('delete from vault.secrets where id='+quote(vaultId)+'::uuid;');
    // Restore the pre-test expansion grants and control metadata. No application
    // identity/password, Vault key, network override or activation is retained.
    let restore="begin;revoke insert on public.contact_requests from anon,authenticated;";
    for(const saved of privileges){
      restore+="do $$declare c text;begin for c in select attname from pg_attribute where attrelid='public.contact_requests'::regclass and attnum>0 and not attisdropped loop execute format('revoke insert (%I) on public.contact_requests from "+saved.role+"',c);end loop;end;$$;";
      if(saved.table_insert)restore+='grant insert on public.contact_requests to '+saved.role+';';
      else if(saved.columns?.length)restore+='grant insert ('+saved.columns.map(name=>'"'+name.replaceAll('"','""')+'"').join(',')+') on public.contact_requests to '+saved.role+';';
    }
    restore+='update app_private.inquiry_email_dispatch_control set '+Object.entries(originalControl).filter(([key])=>key!=='singleton')
      .map(([key,value])=>'"'+key+'"='+(value===null?'null':typeof value==='boolean'?String(value):quote(value))).join(',')+' where singleton;commit;';
    sql(restore);
    const events=JSON.parse(sql("select coalesce(json_agg(json_build_object('nonce',nonce,'request_id',request_id)),'[]') from app_private.inquiry_email_dispatch_events;"));
    for(const event of events)nonces.add(event.nonce);
    if(events.length){
      sql('delete from app_private.inquiry_email_dispatch_events where nonce in ('+events.map(event=>quote(event.nonce)).join(',')+');');
      sql('delete from net._http_response where id in ('+events.map(event=>event.request_id).join(',')+');');
    }
    for(const socket of sockets)socket.destroy();
    if(serverStarted)await new Promise(done=>http.close(done));
    assert.equal(sql("select count(*) from vault.secrets where name='myrealhub_inquiry_worker_signing_key';"),'0');
    assert.equal(sql('select enabled from app_private.inquiry_email_dispatch_control;'),'f');
    assert.equal(sql("select active from cron.job where jobname='myrealhub-inquiry-email-dispatch';"),'f');
  }
}
