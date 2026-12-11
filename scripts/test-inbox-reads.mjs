import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

// R8 inbox/read-marker contracts only. Never point this fixture harness at production.
const workdir=process.argv[2],project='myrealhub-r8-inbox-20261210';
assert.ok(workdir,'Pass the dedicated isolated R8 workdir');
const config=readFileSync(join(resolve(workdir),'supabase/config.toml'),'utf8');
assert.ok(config.includes('project_id = "'+project+'"'));assert.match(config,/\[db\.seed\][^\[]*enabled = false/);
const cli=process.platform==='win32'?join(process.env.USERPROFILE,'scoop/shims/supabase.exe'):'supabase';
const status=JSON.parse(execFileSync(cli,['status','--workdir',workdir,'--output','json'],
 {encoding:'utf8',stdio:['ignore','pipe','pipe']}));
assert.equal(status.API_URL,'http://127.0.0.1:55821');
assert.equal(new URL(status.DB_URL).hostname,'127.0.0.1');assert.equal(new URL(status.DB_URL).port,'55822');
const docker=process.env.R8_TEST_DOCKER??join(process.env.LOCALAPPDATA,'Programs/DockerDesktop/resources/bin/docker.exe');
const sql=statement=>execFileSync(docker,['exec','supabase_db_'+project,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-Atc',statement],
 {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const quote=id=>{assert.match(id,/^[0-9a-f-]{36}$/);return "'"+id+"'::uuid"};
assert.equal(sql('select count(*) from auth.users;'),'0');
assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261210010000';"),'1');
assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261210020000';"),'1');
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(status.API_URL,status.SERVICE_ROLE_KEY,options),anonymous=createClient(status.API_URL,status.ANON_KEY,options);
const actors=[],run=randomBytes(8).toString('hex');
async function actor(role){
 const email='r8-'+run+'-'+randomUUID()+'@example.invalid',password=randomBytes(32).toString('hex');
 const created=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{role}});
 assert.equal(created.error,null);actors.push(created.data.user.id);
 const client=createClient(status.API_URL,status.ANON_KEY,options);
 assert.equal((await client.auth.signInWithPassword({email,password})).error,null);
 return {id:created.data.user.id,client};
}
async function rpc(who,name,args){const result=await who.client.rpc(name,args);assert.equal(result.error,null);return result.data}
let checks=0;const pass=label=>{checks++;console.log('PASS '+label)};
try{
 const a=await actor('user'),b=await actor('user'),provider=await actor('provider'),listing=randomUUID();
 sql("insert into public.provider_profiles(id,user_id,business_name,slug,status) values("+
  quote(listing)+","+quote(provider.id)+",'R8 synthetic provider','r8-inbox-"+run+"','active');");
 sql("insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message,created_at) "+
  "select ('e1820000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,"+quote(listing)+","+quote(a.id)+
  ",'Fixture A','fixture-a@example.invalid','R8 API inquiry '||n,'Initial '||n,now()-n*interval '1 minute' from generate_series(1,130) n;");
 const oldest='e1820000-0000-4000-8000-000000000130',other=randomUUID();
 sql("insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message) values("+
  quote(other)+","+quote(listing)+","+quote(b.id)+",'Fixture B','fixture-b@example.invalid','Other account','PRIVATE OTHER BODY');");
 sql("insert into public.contact_request_messages(contact_request_id,sender_user_id,sender_name_snapshot,body,created_at) "+
  "select "+quote(oldest)+","+quote(a.id)+",'Fixture A',case when n=1 then 'Buried API needle' else 'Old API body '||n end,"+
  "'2026-01-01T12:00:00.123456Z'::timestamptz from generate_series(1,60) n;");
 sql("update public.contact_requests r set last_message_at=(select max(m.created_at) from public.contact_request_messages m where m.contact_request_id=r.id);");
 const markers=()=>sql("select md5(string_agg(id::text||coalesce(provider_last_read_at::text,'')||coalesce(sender_last_read_at::text,''),',' order by id)) from public.contact_requests;");
 const before=markers();
 const first=await rpc(a,'get_my_inbox_page',{target_mode:'consumer'});
 const last=await rpc(a,'get_my_inbox_page',{target_mode:'consumer',target_page:6});
 assert.equal(first.items.length,25);assert.equal(first.totalCount,130);assert.equal(last.items.length,5);
 assert.equal(last.items.at(-1).id,oldest);
 pass('real authenticated inbox API reaches conversations beyond the first 100');
 const found=await rpc(a,'get_my_inbox_page',{target_mode:'consumer',target_query:'buried API needle'});
 assert.equal(found.totalCount,1);assert.equal(found.items[0].id,oldest);
 assert.equal((await rpc(b,'get_my_inbox_page',{target_mode:'consumer',target_query:'buried API needle'})).totalCount,0);
 assert.equal(await rpc(b,'get_my_inbox_thread',{target_mode:'consumer',target_conversation_id:oldest}),null);
 assert.ok((await anonymous.rpc('get_my_inbox_page',{target_mode:'consumer'})).error);
 assert.ok((await admin.rpc('get_my_inbox_page',{target_mode:'consumer'})).error);
 pass('full-history body search and selected-thread reads remain account scoped through PostgREST');
 const group=await rpc(provider,'get_my_inbox_thread',{target_mode:'provider',target_conversation_id:oldest});
 const groups=await rpc(provider,'get_my_inbox_page',{target_mode:'provider'});
 assert.equal(groups.totalCount,2);assert.equal(group.summary.requestCount,130);
 pass('provider API groups all requests before paging instead of truncating the group');
 const thread=await rpc(a,'get_my_inbox_thread',{target_mode:'consumer',target_conversation_id:oldest});
 assert.equal(thread.messages.length,50);assert.equal(thread.hasOlder,true);assert.ok(thread.nextCursor.createdAt.includes('.123456'));
 const older=await rpc(a,'get_my_inbox_thread',{target_mode:'consumer',target_conversation_id:oldest,
  target_before_created_at:thread.nextCursor.createdAt,target_before_id:thread.nextCursor.id});
 assert.equal(older.messages.length,11);assert.equal(older.hasOlder,false);
 assert.equal(new Set([...older.messages,...thread.messages].map(m=>m.id)).size,61);
 pass('message cursor round-trips microseconds and loads all older messages without duplicates');
 assert.equal(markers(),before);
 for(const table of ['app_private.abuse_quota_operations','app_private.conversation_write_receipts','app_private.inquiry_email_jobs'])
  assert.equal(sql('select count(*) from '+table+';'),'0');
 pass('API reads neither mark history read nor create mutation receipts, quota charges or email jobs');
 const seen=group.summary.lastMessageAt;
 assert.equal(await rpc(provider,'mark_my_inbox_thread_read',{target_mode:'provider',target_conversation_id:oldest,target_seen_at:seen}),true);
 assert.equal((await rpc(provider,'get_my_inbox_thread',{target_mode:'provider',target_conversation_id:oldest})).summary.unread,false);
 assert.equal(sql("select count(*) from app_private.abuse_quota_operations where action='conversation_activity';"),'1');
 assert.equal(await rpc(b,'mark_my_inbox_thread_read',{target_mode:'consumer',target_conversation_id:oldest,target_seen_at:seen}),false);
 assert.ok((await anonymous.rpc('mark_my_inbox_thread_read',{target_mode:'provider',target_conversation_id:oldest,target_seen_at:seen})).error);
 assert.ok((await admin.rpc('mark_my_inbox_thread_read',{target_mode:'provider',target_conversation_id:oldest,target_seen_at:seen})).error);
 pass('authenticated opening marks the complete provider group once and denies unrelated/anonymous/service access');
 sql("insert into public.contact_request_messages(contact_request_id,sender_user_id,sender_name_snapshot,body) values("+
  quote(oldest)+","+quote(a.id)+",'Fixture A','New message after read snapshot');");
 assert.equal(await rpc(provider,'mark_my_inbox_thread_read',{target_mode:'provider',target_conversation_id:oldest,target_seen_at:seen}),true);
 assert.equal((await rpc(provider,'get_my_inbox_thread',{target_mode:'provider',target_conversation_id:oldest})).summary.unread,true);
 assert.equal(sql("select count(*) from app_private.abuse_quota_operations where action='conversation_activity';"),'1');
 pass('reopening the same snapshot stays quota neutral and leaves later incoming activity unread');
 console.log('PASS '+checks+' R8 API scenarios; no production requests or emails');
}finally{
 if(actors.length)sql('delete from app_private.abuse_quota_operations where namespace_subject in ('+actors.map(id=>quote(id)+'::text').join(',')+');');
 for(const id of actors)assert.equal((await admin.auth.admin.deleteUser(id)).error,null);
 for(const table of ['auth.users','public.profiles','public.provider_profiles','public.contact_requests',
  'public.contact_request_messages','app_private.inquiry_email_jobs','app_private.abuse_quota_operations'])
  assert.equal(sql('select count(*) from '+table+';'),'0','Isolated cleanup '+table);
}
