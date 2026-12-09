import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';

const workdir=process.argv[2];
assert.ok(workdir,'Pass the dedicated R7 isolated workdir');
const config=readFileSync(join(resolve(workdir),'supabase/config.toml'),'utf8');
const project='myrealhub-r7-quotas-20261208';
assert.ok(config.includes('project_id = "'+project+'"'));assert.match(config,/\[db\.seed\][^\[]*enabled = false/);
let status;
try{status=JSON.parse(execFileSync(process.platform==='win32'?'supabase.exe':'supabase',['status','--workdir',workdir,'--output','json'],
  {encoding:'utf8',stdio:['ignore','pipe','pipe']}));}catch{throw Error('Dedicated R7 database unavailable');}
assert.equal(status.API_URL,'http://127.0.0.1:55721');assert.equal(new URL(status.DB_URL).port,'55722');
assert.equal(new URL(status.DB_URL).hostname,'127.0.0.1');
const docker=process.env.R7_TEST_DOCKER??(process.platform==='win32'?join(process.env.LOCALAPPDATA,'Programs/DockerDesktop/resources/bin/docker.exe'):'docker');
const sql=statement=>execFileSync(docker,['exec','supabase_db_'+project,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-Atc',statement],
  {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
assert.equal(sql('select count(*) from auth.users;'),'0');
assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261208030000';"),'1');
assert.equal(sql('select count(*) from app_private.abuse_quota_operations;'),'0');
const admin=createClient(status.API_URL,status.SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const actors=[],processes=new Set();const providerId=randomUUID(),slowId=randomUUID(),run=randomBytes(6).toString('hex');
const privateAddress='private-'+run+'@example.invalid';
let checks=0,slowInstalled=false,fixturePolicies=false;
const passed=label=>{checks++;console.log('PASS '+label);};
const uuid=value=>{assert.match(value,/^[0-9a-f-]{36}$/);return "'"+value+"'::uuid";};
function configure(action,scope,window,allowance){
  assert.ok(['message_send','inquiry_email_attempt'].includes(action));assert.ok(['pair','global'].includes(scope));
  sql("select app_private.configure_abuse_quota_allowance('"+action+"','"+scope+"','count',"+window+','+allowance+
    ",(select revision from app_private.abuse_quota_rules where action='"+action+"' and scope='"+scope+"' and metric='count' and window_seconds="+window+
    "),'isolated R7 business API fixture');");
}
async function actor(role){
  const password=randomBytes(32).toString('hex'),email=role+'-'+randomUUID()+'@example.invalid';
  const result=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{role}});
  assert.equal(result.error,null);const id=result.data.user.id;actors.push(id);
  assert.equal((await admin.from('profiles').update({role:role==='provider'?'provider':'user'}).eq('id',id)).error,null);
  const client=createClient(status.API_URL,status.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const signed=await client.auth.signInWithPassword({email,password});assert.equal(signed.error,null);
  return {id,token:signed.data.session.access_token};
}
async function rpc(actor,name,args){
  const response=await fetch(status.API_URL+'/rest/v1/rpc/'+name,{method:'POST',
    headers:{apikey:status.ANON_KEY,Authorization:'Bearer '+actor.token,'Content-Type':'application/json'},body:JSON.stringify(args)});
  const body=await response.json();assert.ok(!JSON.stringify(body).includes(privateAddress));
  return {status:response.status,body};
}
async function worker(name,args){
  const result=await admin.rpc(name,args);assert.equal(result.error,null);return result.data;
}
async function adapter(actor){
  const child=fork(fileURLToPath(new URL('./helpers/r7-workflow-fixture-process.mjs',import.meta.url)),[],{
    stdio:['ignore','ignore','ignore','ipc'],env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP}});
  processes.add(child);
  const ready=await new Promise((done,reject)=>{
    const timer=setTimeout(()=>reject(Error('Adapter did not start')),10000);
    child.once('error',reject);child.once('message',message=>{clearTimeout(timer);done(message);});
    child.send({type:'start',api:status.API_URL,key:status.ANON_KEY,token:actor.token,providerId});
  });
  return {child,pid:ready.pid,url:'http://127.0.0.1:'+ready.port};
}
async function request(instance,path,input){
  const response=await fetch(instance.url+path,{method:'POST',signal:AbortSignal.timeout(10000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  return {status:response.status,body:await response.json()};
}
async function waitSql(statement){
  for(let i=0;i<40;i++){if(sql(statement)==='t')return;await delay(40);}throw Error('Expected database overlap not observed');
}
const messageCount=requestId=>Number(sql('select count(*) from public.contact_request_messages where contact_request_id='+uuid(requestId)+';'));
const usage=(action,actorId)=>Number(sql("select count(*) from app_private.abuse_quota_events where action='"+action+"' and scope='account' and subject="+
  "'"+actorId+"';"));
async function preparedClaim(){
  const claim=await worker('claim_inquiry_email_job',{target_nonce:randomUUID(),target_signed_at:new Date().toISOString()});
  assert.equal(claim.status,'claimed');const job=claim.job;
  const payload={version:1,recipient:job.recipient_email,from_address:'no-reply@example.invalid',
    message_id:'<inquiry-'+job.idempotency_key+'@myrealhub.ca>',transport_binding:'1'.repeat(64),
    raw_base64:Buffer.from('Synthetic SQL fixture MIME, never sent').toString('base64')};
  await worker('prepare_inquiry_email_job',{target_job_id:job.id,target_lease_token:job.lease_token,target_payload:payload});
  return job;
}
try{
  const customer=await actor('user'),provider=await actor('provider'),other=await actor('user');
  assert.equal((await admin.from('provider_profiles').insert({id:providerId,user_id:provider.id,slug:'r7-fixture-'+run,
    display_name:'Fixture provider',status:'active',contact_delivery_method:'email'})).error,null);
  assert.equal((await admin.from('provider_notification_preferences').upsert({provider_profile_id:providerId,notification_email:privateAddress})).error,null);
  const first=await adapter(customer),second=await adapter(customer);assert.notEqual(first.pid,second.pid);
  sql("create function app_private.r7_slow_inquiry_fixture() returns trigger language plpgsql as $$begin if new.submission_id="+uuid(slowId)+
    " then perform pg_sleep(0.8);end if;return new;end;$$;revoke all on function app_private.r7_slow_inquiry_fixture() from public,anon,authenticated,service_role;"+
    "create trigger r7_slow_inquiry_fixture before insert on public.contact_requests for each row execute function app_private.r7_slow_inquiry_fixture();");
  slowInstalled=true;
  const held=request(first,'/inquiry',{operationId:slowId});
  await waitSql("select exists(select 1 from pg_stat_activity where pid<>pg_backend_pid() and wait_event='PgSleep' and query like '%create_inquiry_submission%');");
  const pending=[request(second,'/inquiry',{operationId:randomUUID()}),request(first,'/inquiry',{operationId:randomUUID()}),request(second,'/inquiry',{operationId:randomUUID()})];
  await waitSql("select exists(select 1 from pg_stat_activity where pid<>pg_backend_pid() and wait_event_type='Lock' and query like '%create_inquiry_submission%');");
  const raced=await Promise.all([held,...pending]);
  assert.equal(raced.filter(r=>r.status===200).length,2);assert.equal(raced.filter(r=>r.status===429).length,2);
  sql('drop trigger r7_slow_inquiry_fixture on public.contact_requests;drop function app_private.r7_slow_inquiry_fixture();');slowInstalled=false;
  const accepted=raced.filter(r=>r.status===200);const requestA=accepted[0].body.contact_request_id,requestB=accepted[1].body.contact_request_id;
  assert.equal(sql('select count(*) from public.contact_requests;'),'2');assert.equal(sql('select count(*) from app_private.inquiry_email_jobs;'),'2');
  assert.equal(usage('inquiry_create',customer.id),2);
  passed('two independent authenticated processes cannot exceed the default inquiry-pair allowance');
  for(const denial of raced.filter(r=>r.status===429))assert.ok(JSON.parse(denial.body.details).retry_after_seconds>0);
  assert.equal((await request(second,'/inquiry',{operationId:slowId})).body.created,false);
  assert.equal((await rpc(customer,'get_inquiry_submission_receipt',{target_submission_id:slowId})).body.contact_request_id,requestA);
  assert.equal(usage('inquiry_create',customer.id),2);
  passed('direct HTTP 429 has retry metadata while exact inquiry replay and receipt recovery remain available');

  const operation=randomUUID();
  await assert.rejects(request(first,'/message',{operationId:operation,requestId:requestA,dropResponse:true}),TypeError);
  assert.equal(messageCount(requestA),2);
  const recovered=await request(second,'/message',{operationId:operation,requestId:requestA});
  assert.equal(recovered.status,200);assert.equal(recovered.body.replayed,true);assert.equal(messageCount(requestA),2);
  assert.equal(usage('message_send',customer.id),1);
  passed('lost message response is recovered through the other process without another reply or charge');
  assert.equal((await request(first,'/message',{operationId:operation,requestId:requestA,text:'Changed'})).status,409);
  assert.equal((await rpc(customer,'send_contact_request_message',{target_contact_request_id:requestB,message_body:'Legacy reply'})).status,200);
  configure('message_send','pair',60,2);fixturePolicies=true;
  assert.equal((await request(second,'/message',{operationId:randomUUID(),requestId:requestB})).status,429);
  assert.equal((await rpc(customer,'send_contact_request_message',{target_contact_request_id:requestA,message_body:'Legacy excess'})).status,429);
  assert.equal(usage('message_send',customer.id),2);
  passed('new inquiry IDs and legacy message signatures cannot bypass the shared conversation allowance');
  assert.equal((await rpc(other,'send_contact_request_message_once',{target_contact_request_id:requestA,message_body:'Intrusion',target_operation_id:randomUUID()})).status,403);
  assert.equal((await rpc(other,'get_conversation_write_receipt',{target_operation_id:operation})).body,null);
  passed('unrelated accounts cannot send messages or discover another account receipt');

  assert.equal((await rpc(provider,'send_contact_request_message_once',{target_contact_request_id:requestA,message_body:'Provider reply',target_operation_id:randomUUID()})).status,200);
  const rejection=randomUUID(),rejectArgs={target_contact_request_id:requestB,target_status:'rejected',target_provider_note:'Provider note',target_operation_id:rejection};
  assert.equal((await rpc(provider,'update_contact_request_status_once',rejectArgs)).status,200);
  const noteCount=messageCount(requestB);
  assert.equal((await rpc(provider,'update_contact_request_status_once',rejectArgs)).body.replayed,true);
  assert.equal(messageCount(requestB),noteCount);assert.equal(usage('message_send',provider.id),2);
  assert.equal((await rpc(provider,'update_contact_request_conversation_status',{target_contact_request_id:requestA,target_status:'rejected',target_provider_note:'Legacy excess note'})).status,429);
  assert.equal(usage('conversation_activity',provider.id),1);
  passed('provider reply and rejection note share its own budget; status retry is once and failed note rolls back activity');

  configure('inquiry_email_attempt','global',3600,1);
  const jobA=await preparedClaim();
  const startA=await worker('start_inquiry_email_attempt',{target_job_id:jobA.id,target_lease_token:jobA.lease_token});assert.equal(startA.status,'send');
  await worker('finish_inquiry_email_attempt',{target_job_id:jobA.id,target_lease_token:jobA.lease_token,target_attempt_id:startA.attempt_id,
    target_outcome:'temporary_failure',target_error_code:'smtp_temporary_failure',target_retry_after_seconds:null});
  const jobB=await preparedClaim();
  const startB=await worker('start_inquiry_email_attempt',{target_job_id:jobB.id,target_lease_token:jobB.lease_token});
  assert.equal(startB.state,'retry_wait');
  const deferred=JSON.parse(sql('select json_build_object(\'attempts\',attempt_count,\'key\',idempotency_key,\'state\',state) from app_private.inquiry_email_jobs where id='+uuid(jobB.id)+';'));
  assert.equal(deferred.attempts,0);assert.equal(deferred.key,jobB.idempotency_key);
  assert.equal(sql('select count(*) from public.contact_requests;'),'2');
  passed('real worker RPC defers a saved notification at the email quota without starting an attempt');
  sql("update app_private.abuse_quota_events set admitted_at=clock_timestamp()-interval '61 minutes' where action='inquiry_email_attempt';"+
    "update app_private.abuse_quota_operations set admitted_at=clock_timestamp()-interval '61 minutes' where action='inquiry_email_attempt';"+
    "update app_private.inquiry_email_jobs set next_attempt_at=clock_timestamp()-interval '1 second' where id="+uuid(jobB.id)+';');
  const resumed=await preparedClaim();assert.equal(resumed.id,jobB.id);assert.equal(resumed.idempotency_key,jobB.idempotency_key);
  assert.equal((await worker('start_inquiry_email_attempt',{target_job_id:resumed.id,target_lease_token:resumed.lease_token})).status,'send');
  passed('the same deferred job becomes eligible with its original email identity; no SMTP transport is invoked by this harness');
  console.log('PASS '+checks+' real Auth/API R7 workflow scenarios');
}finally{
  await Promise.all([...processes].map(child=>new Promise(done=>{
    const timer=setTimeout(()=>child.kill(),2000);child.once('exit',()=>{clearTimeout(timer);done();});child.send({type:'stop'});
  })));
  if(slowInstalled)sql('drop trigger if exists r7_slow_inquiry_fixture on public.contact_requests;drop function if exists app_private.r7_slow_inquiry_fixture();');
  if(fixturePolicies){configure('message_send','pair',60,10);configure('inquiry_email_attempt','global',3600,20);}
  if(actors.length){
    const actorList=actors.map(value=>"'"+value+"'").join(',');
    sql("delete from app_private.abuse_quota_operations o where exists(select 1 from app_private.abuse_quota_events e where e.operation_row_id=o.id and "+
      "((e.scope='account' and e.subject in ("+actorList+")) or (e.scope='provider' and e.subject='"+providerId+"')));");
  }
  assert.equal((await admin.from('provider_profiles').delete().eq('id',providerId)).error,null);
  for(const id of actors)assert.equal((await admin.auth.admin.deleteUser(id)).error,null);
  for(const table of ['auth.users','public.contact_requests','public.contact_request_messages','app_private.inquiry_email_jobs',
    'app_private.conversation_write_receipts','app_private.abuse_quota_operations','app_private.abuse_quota_events']){
    assert.equal(sql('select count(*) from '+table+';'),'0','Isolated fixture cleanup: '+table);
  }
}
