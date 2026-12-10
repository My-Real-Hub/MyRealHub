import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const workdir=process.argv[2],project='myrealhub-r7-quotas-20261208';
assert.ok(workdir,'Pass the dedicated isolated R7 workdir');
const config=readFileSync(join(resolve(workdir),'supabase/config.toml'),'utf8');
assert.ok(config.includes('project_id = "'+project+'"'));assert.match(config,/\[db\.seed\][^\[]*enabled = false/);
let status;
try{status=JSON.parse(execFileSync(process.platform==='win32'?'supabase.exe':'supabase',
 ['status','--workdir',workdir,'--output','json'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));}catch{throw Error('R7 isolated stack unavailable');}
assert.equal(status.API_URL,'http://127.0.0.1:55721');assert.equal(new URL(status.DB_URL).port,'55722');assert.equal(new URL(status.DB_URL).hostname,'127.0.0.1');
const docker=process.env.R7_TEST_DOCKER??join(process.env.LOCALAPPDATA,'Programs/DockerDesktop/resources/bin/docker.exe');
const sql=statement=>execFileSync(docker,['exec','supabase_db_'+project,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-Atc',statement],
 {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
assert.equal(sql('select count(*) from auth.users;'),'0');
assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261208040000';"),'1');
assert.equal(sql('select count(*) from supabase_migrations.schema_migrations;'),'54');
assert.equal(sql('select count(*) from app_private.abuse_quota_operations;'),'0');
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(status.API_URL,status.SERVICE_ROLE_KEY,opts),anonymous=createClient(status.API_URL,status.ANON_KEY,opts);
const actors=[],processes=[],paths=new Map(),run=randomBytes(6).toString('hex');
let checks=0;const passed=label=>{checks++;console.log('PASS '+label);};
const quoted=value=>{assert.match(value,/^[0-9a-f-]{36}$/);return "'"+value+"'::uuid";};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6f1sAAAAASUVORK5CYII=','base64');
const usage=(action,id)=>Number(sql("select count(*) from app_private.abuse_quota_events where action='"+action+"' and scope='account' and subject='"+id+"';"));
async function actor(role){
 const email='r7-'+run+'-'+randomUUID()+'@example.invalid',password=randomBytes(32).toString('hex');
 const created=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{role:role==='provider'?'provider':'user'}});
 assert.equal(created.error,null);const id=created.data.user.id;actors.push(id);
 if(role==='admin')assert.equal((await admin.from('profiles').update({role:'admin'}).eq('id',id)).error,null);
 const client=createClient(status.API_URL,status.ANON_KEY,opts);
 const signed=await client.auth.signInWithPassword({email,password});assert.equal(signed.error,null);
 return {id,client,token:signed.data.session.access_token};
}
function uploadArgs(id=randomUUID(),purpose='account_avatar'){
 return {target_operation_id:id,target_purpose:purpose,target_mime_type:'image/png',target_size:png.length,target_content_hash:'a'.repeat(64)};
}
async function reserve(who,args){
 const r=await who.client.rpc('reserve_image_upload',args);assert.equal(r.error,null);
 paths.set(r.data.bucket_id+'/'+r.data.object_path,{bucket:r.data.bucket_id,path:r.data.object_path});return r.data;
}
async function sign(reservation){
 const r=await admin.storage.from(reservation.bucket_id).createSignedUploadUrl(reservation.object_path,{upsert:false});assert.equal(r.error,null);return r.data.token;
}
async function upload(who,reservation,token,body=png,type='image/png',upsert=false){
 return who.client.storage.from(reservation.bucket_id).uploadToSignedUrl(reservation.object_path,token,body,{contentType:type,upsert});
}
async function adapter(who){
 const child=fork(fileURLToPath(new URL('./helpers/r7-upload-fixture-process.mjs',import.meta.url)),[],{
  stdio:['ignore','ignore','ignore','ipc'],env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP}});
 processes.push(child);
 const ready=await new Promise((done,reject)=>{
  const timer=setTimeout(()=>reject(Error('Fixture process unavailable')),10000);
  child.once('error',reject);child.once('message',message=>{clearTimeout(timer);done(message);});
  child.send({api:status.API_URL,key:status.ANON_KEY,token:who.token});
 });return {pid:ready.pid,url:'http://127.0.0.1:'+ready.port};
}
async function call(instance,name,args){
 const r=await fetch(instance.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,args}),signal:AbortSignal.timeout(15000)});
 return {status:r.status,body:await r.json()};
}
try{
 const provider=await actor('provider'),other=await actor('user'),operator=await actor('admin');
 const first=await adapter(provider),second=await adapter(provider);assert.notEqual(first.pid,second.pid);
 const op=randomUUID(),args=uploadArgs(op);
 const races=await Promise.all([call(first,'reserve_image_upload',args),call(second,'reserve_image_upload',args)]);
 assert.equal(races[0].status,200);assert.equal(races[1].status,200);assert.equal(races[0].body.object_path,races[1].body.object_path);
 const avatar=await reserve(provider,args);assert.equal(usage('upload_ticket',provider.id),1);
 passed('two independent authenticated processes share one immutable reservation and one quota charge');
 const rawPath=provider.id+'/unbudgeted.png';
 assert.ok((await provider.client.storage.from('provider-profile-images').upload(rawPath,png,{contentType:'image/png'})).error);
 assert.ok((await provider.client.storage.from('provider-profile-images').upload(rawPath,png,{contentType:'image/png',upsert:true})).error);
 assert.ok((await provider.client.storage.from('provider-profile-images').createSignedUploadUrl(rawPath)).error);
 assert.ok((await anonymous.rpc('reserve_image_upload',uploadArgs())).error);
 assert.ok((await admin.rpc('reserve_image_upload',uploadArgs())).error);
 passed('raw uploads, upserts and self-issued capabilities cannot bypass the authenticated reservation path');
 const token=await sign(avatar);assert.equal((await upload(provider,avatar,token)).error,null);
 assert.ok((await upload(provider,avatar,token,png,'image/png',true)).error);
 assert.ok((await provider.client.storage.from('feedback-screenshots').uploadToSignedUrl(avatar.object_path,token,png,{contentType:'image/png'})).error);
 assert.ok((await provider.client.storage.from(avatar.bucket_id).uploadToSignedUrl(avatar.object_path+'.other',token,png,{contentType:'image/png'})).error);
 assert.ok((await provider.client.storage.from(avatar.bucket_id).update(avatar.object_path,png,{contentType:'image/png'})).error);
 passed('signed tokens are bound to a bucket and path, and cannot overwrite an existing object');
 assert.ok((await provider.client.storage.from(avatar.bucket_id).copy(avatar.object_path,rawPath)).error);
 assert.ok((await provider.client.storage.from(avatar.bucket_id).move(avatar.object_path,rawPath)).error);
 await provider.client.storage.from(avatar.bucket_id).remove([avatar.object_path]);
 assert.equal((await admin.storage.from(avatar.bucket_id).exists(avatar.object_path)).data,true);
 assert.ok((await upload(provider,avatar,token)).error);
 assert.equal((await admin.storage.from(avatar.bucket_id).exists(rawPath)).data,false);
 passed('copy, move and delete/re-upload cannot allocate an unbudgeted object or reuse an occupied slot');
 const screenshotArgs=uploadArgs(randomUUID(),'feedback_screenshot'),screenshot=await reserve(provider,screenshotArgs),screenshotToken=await sign(screenshot);
 assert.equal((await upload(provider,screenshot,screenshotToken)).error,null);
 assert.ok((await anonymous.storage.from(screenshot.bucket_id).download(screenshot.object_path)).error);
 assert.ok((await other.client.storage.from(screenshot.bucket_id).download(screenshot.object_path)).error);
 assert.equal((await provider.client.storage.from(screenshot.bucket_id).download(screenshot.object_path)).error,null);
 assert.equal((await operator.client.storage.from(screenshot.bucket_id).download(screenshot.object_path)).error,null);
 passed('screenshots remain private to their owner and authorized administrators');
 assert.equal((await reserve(provider,args)).uploaded,true);assert.equal(usage('upload_ticket',provider.id),2);
 const settings=await admin.from('profiles').select('settings_revision').eq('id',provider.id).single();assert.equal(settings.error,null);
 const fields={full_name:'Fixture identity',phone:null,bio:null,avatar_path:avatar.object_path,
  avatar_url:status.API_URL+'/storage/v1/object/public/provider-profile-images/'+avatar.object_path};
 assert.equal((await provider.client.rpc('save_account_profile',{expected_revision:settings.data.settings_revision,profile_fields:fields})).error,null);
 const listingFields={display_name:'Fixture provider',profile_image_path:avatar.object_path,
  profile_image_url:'https://fixture.supabase.co/storage/v1/object/public/provider-profile-images/'+avatar.object_path};
 const listingSave={expected_revision:0,fields:listingFields,language_ids:[],specialty_ids:[],region_ids:[],intent:'draft'};
 assert.equal((await provider.client.rpc('save_provider_listing',listingSave)).error?.code,'23514');
 const listing=await reserve(provider,uploadArgs(randomUUID(),'listing_image'));
 assert.equal((await upload(provider,listing,await sign(listing))).error,null);
 listingSave.fields={...listingFields,profile_image_path:listing.object_path,profile_image_url:'https://fixture.supabase.co/storage/v1/object/public/provider-profile-images/'+listing.object_path};
 assert.equal((await provider.client.rpc('save_provider_listing',listingSave)).error,null);
 const revision=await admin.from('profiles').select('settings_revision,avatar_path').eq('id',provider.id).single();
 assert.equal(revision.data.avatar_path,avatar.object_path);
 assert.equal((await provider.client.rpc('save_account_profile',{expected_revision:revision.data.settings_revision,
  profile_fields:{...fields,avatar_path:listing.object_path,avatar_url:status.API_URL+'/storage/v1/object/public/provider-profile-images/'+listing.object_path}})).error?.code,'23514');
 passed('account and listing RPCs enforce ownership, completed upload and distinct image purpose');
 const feedbackId=randomUUID(),feedbackArgs={target_operation_id:feedbackId,target_type:'bug',target_title:'R7 API fixture',
  target_description:'Synthetic feedback',target_current_page_url:null,target_screenshot_path:screenshot.object_path};
 const reports=await Promise.all([call(first,'submit_platform_feedback_once',feedbackArgs),call(second,'submit_platform_feedback_once',feedbackArgs)]);
 assert.equal(reports[0].status,200);assert.equal(reports[1].status,200);assert.equal(reports[0].body.id,reports[1].body.id);
 assert.equal(usage('feedback_submit',provider.id),1);
 assert.equal((await provider.client.rpc('get_feedback_submission_receipt',{target_operation_id:feedbackId})).data.id,reports[0].body.id);
 assert.equal((await other.client.rpc('get_feedback_submission_receipt',{target_operation_id:feedbackId})).data,null);
 assert.equal(sql('select current_page_url is null from public.platform_feedback where id='+quoted(reports[0].body.id)+';'),'t');
 assert.equal((await provider.client.rpc('submit_platform_feedback_once',{...feedbackArgs,target_current_page_url:'   '})).data.id,reports[0].body.id);
 for(const value of ['https://outside.test','https://myrealhub.ca.outside.test','https://myrealhub.ca@outside.test','http://myrealhub.ca']){
  assert.equal((await provider.client.rpc('submit_platform_feedback_once',{...feedbackArgs,target_operation_id:randomUUID(),target_current_page_url:value})).error?.code,'23514');
 }
 assert.equal(usage('feedback_submit',provider.id),1);
 passed('optional feedback URL stays null and blank retries replay; direct RPC rejects external URL disguises without quota charges');
 assert.equal((await provider.client.rpc('submit_platform_feedback_once',{...feedbackArgs,target_description:'Changed'})).error?.code,'PT409');
 assert.equal((await provider.client.rpc('submit_platform_feedback_once',{...feedbackArgs,target_operation_id:randomUUID(),target_screenshot_path:avatar.object_path})).error?.code,'23514');
 assert.equal((await provider.client.rpc('submit_platform_feedback',{target_type:'bug',target_title:'Second fixture',target_description:'Synthetic',target_current_page_url:'https://myrealhub.ca/feedback'})).error,null);
 assert.equal((await provider.client.rpc('submit_platform_feedback',{target_type:'bug',target_title:'Excess fixture',target_description:'Synthetic',target_current_page_url:'https://myrealhub.ca/feedback'})).error?.code,'PT429');
 assert.equal((await provider.client.rpc('submit_platform_feedback_once',feedbackArgs)).data.id,reports[0].body.id);
 passed('feedback retries across processes create one report; legacy RPC and new UUIDs share the same burst limit');
 const ownHistory=await provider.client.rpc('get_my_platform_feedback',{target_page:1});
 assert.equal(ownHistory.error,null);assert.equal(ownHistory.data.total_count,2);assert.equal(ownHistory.data.items.length,2);
 const ownEntry=await provider.client.rpc('get_my_platform_feedback_entry',{target_feedback_id:reports[0].body.id});
 assert.equal(ownEntry.error,null);assert.equal(ownEntry.data.screenshot_path,screenshot.object_path);
 assert.ok(!Object.hasOwn(ownEntry.data,'internal_notes'));assert.ok(!Object.hasOwn(ownEntry.data,'reporter_email_snapshot'));
 assert.equal((await other.client.rpc('get_my_platform_feedback_entry',{target_feedback_id:reports[0].body.id})).data,null);
 assert.equal((await other.client.rpc('get_my_platform_feedback',{target_page:1})).data.total_count,0);
 assert.ok((await anonymous.rpc('get_my_platform_feedback',{target_page:1})).error);
 assert.ok((await admin.rpc('get_my_platform_feedback',{target_page:1})).error);
 passed('real history RPCs expose only the sender own reports and attachments; other users, anonymous and service role are denied');
 assert.equal((await operator.client.rpc('update_platform_feedback',{target_feedback_id:reports[0].body.id,
  target_status:'reviewing',target_internal_notes:'PRIVATE R7 HISTORY FIXTURE'})).error,null);
 const updatedEntry=await provider.client.rpc('get_my_platform_feedback_entry',{target_feedback_id:reports[0].body.id});
 assert.equal(updatedEntry.data.status,'reviewing');assert.ok(!JSON.stringify(updatedEntry.data).includes('PRIVATE'));
 passed('administrator status changes are visible to the sender while internal notes remain private');
 const replyArgs={target_feedback_id:reports[0].body.id,target_status:'planned',
  target_internal_notes:'PRIVATE R7 REPLY TRIAGE',target_user_reply:'Thanks for reporting this. It is planned.',
  target_expected_updated_at:updatedEntry.data.updated_at};
 const replyQueue=await operator.client.rpc('get_admin_platform_feedback_with_replies');
 assert.equal(replyQueue.error,null);assert.equal(replyQueue.data.length,2);
 assert.equal((await operator.client.rpc('update_platform_feedback_with_reply',replyArgs)).error,null);
 const withReply=await provider.client.rpc('get_my_platform_feedback_entry',{target_feedback_id:reports[0].body.id});
 assert.equal(withReply.data.user_reply,replyArgs.target_user_reply);assert.equal(withReply.data.has_reply,true);
 assert.equal(withReply.data.status,'planned');assert.ok(withReply.data.user_reply_updated_at);
 assert.ok(!JSON.stringify(withReply.data).includes('PRIVATE'));
 const repliedHistory=await provider.client.rpc('get_my_platform_feedback');
 assert.equal(repliedHistory.data.items.find(row=>row.id===reports[0].body.id).has_reply,true);
 assert.equal((await other.client.rpc('get_my_platform_feedback_entry',{target_feedback_id:reports[0].body.id})).data,null);
 passed('administrator reply reaches only its sender and stays separate from private notes in real API results');
 for(const client of [provider.client,other.client,anonymous,admin]){
  assert.ok((await client.rpc('update_platform_feedback_with_reply',replyArgs)).error);
  assert.ok((await client.rpc('get_admin_platform_feedback_with_replies')).error);
 }
 assert.equal((await operator.client.rpc('update_platform_feedback_with_reply',{...replyArgs,
  target_status:'closed',target_user_reply:'STALE REPLY'})).error?.code,'PT409');
 assert.equal((await provider.client.rpc('get_my_platform_feedback_entry',{target_feedback_id:reports[0].body.id})).data.user_reply,replyArgs.target_user_reply);
 passed('direct callers cannot forge administrator replies and stale admin requests cannot overwrite a saved reply');
 const latestQueue=await operator.client.rpc('get_admin_platform_feedback_with_replies');
 assert.equal(latestQueue.data.find(row=>row.id===reports[0].body.id).user_reply,replyArgs.target_user_reply);
 assert.equal((await operator.client.rpc('update_platform_feedback_with_reply',{...replyArgs,target_user_reply:' ',
  target_expected_updated_at:withReply.data.updated_at})).error,null);
 const cleared=await provider.client.rpc('get_my_platform_feedback_entry',{target_feedback_id:reports[0].body.id});
 assert.equal(cleared.data.user_reply,null);assert.equal(cleared.data.user_reply_updated_at,null);assert.equal(cleared.data.has_reply,false);
 passed('administrator can clear the reply without exposing private notes or altering the original report');
 const payload=await reserve(other,uploadArgs()),payloadToken=await sign(payload);
 assert.ok((await upload(other,payload,payloadToken,Buffer.alloc(5242881))).error);
 assert.ok((await upload(other,payload,payloadToken,Buffer.from('<svg/>'),'image/svg+xml')).error);
 assert.equal((await upload(other,payload,payloadToken,Buffer.alloc(5242880))).error,null);
 assert.equal(usage('upload_ticket',other.id),1);
 passed('Storage enforces real 5 MiB and MIME limits; failed transfer retries use the original charged slot');
 await reserve(provider,uploadArgs(randomUUID(),'feedback_screenshot'));
 assert.equal((await provider.client.rpc('reserve_image_upload',uploadArgs(randomUUID(),'feedback_screenshot'))).error?.code,'PT429');
 await reserve(provider,uploadArgs());
 assert.equal(usage('upload_ticket',provider.id),5);
 const denied=await provider.client.rpc('reserve_image_upload',uploadArgs());assert.equal(denied.error?.code,'PT429');
 assert.ok(JSON.parse(denied.error.details).retry_after_seconds>0);
 assert.equal(usage('upload_ticket',provider.id),5);
 assert.equal(sql("select sum(cost_units) from app_private.abuse_quota_events where action='upload_ticket' and scope='account' and subject='"+provider.id+"';"),'26214400');
 passed('screenshot sub-limits and the combined upload cap include unused reservations at fixed 5 MiB cost');
 console.log('PASS '+checks+' real Auth/Storage R7 scenarios; no production requests or emails');
}finally{
 for(const child of processes)await new Promise(done=>{
  const timer=setTimeout(()=>child.kill(),2000);child.once('exit',()=>{clearTimeout(timer);done();});if(child.connected)child.send({type:'stop'});else{clearTimeout(timer);done();}
 });
 for(const bucket of ['provider-profile-images','feedback-screenshots']){
  const names=[...paths.values()].filter(p=>p.bucket===bucket).map(p=>p.path);
  if(names.length)assert.equal((await admin.storage.from(bucket).remove(names)).error,null);
 }
 if(actors.length){
  const list=actors.map(quoted).join(',');
  sql("delete from app_private.abuse_quota_operations where action in ('upload_ticket','feedback_submit') and namespace_subject in ("+actors.map(id=>"'"+id+"'").join(',')+");");
  sql('delete from public.platform_feedback where reporter_user_id in ('+list+');');
  sql('delete from public.provider_profiles where user_id in ('+list+');');
 }
 for(const id of actors)assert.equal((await admin.auth.admin.deleteUser(id)).error,null);
 for(const table of ['auth.users','public.platform_feedback','public.provider_profiles','app_private.image_upload_reservations',
  'app_private.feedback_submission_receipts','app_private.abuse_quota_operations','app_private.abuse_quota_events','storage.objects']){
  assert.equal(sql('select count(*) from '+table+';'),'0','Isolated cleanup: '+table);
 }
}

