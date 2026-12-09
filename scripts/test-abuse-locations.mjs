import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync, fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createClient } from '@supabase/supabase-js';
const workdir=process.argv[2],project='myrealhub-r7-quotas-20261208';
assert.ok(workdir,'Pass the isolated R7 workdir');
const config=readFileSync(join(resolve(workdir),'supabase/config.toml'),'utf8');
assert.ok(config.includes('project_id = "'+project+'"'));assert.match(config,/\[db\.seed\][^\[]*enabled = false/);
let status;
try{status=JSON.parse(execFileSync(process.platform==='win32'?'supabase.exe':'supabase',['status','--workdir',workdir,'--output','json'],
 {encoding:'utf8',stdio:['ignore','pipe','pipe']}));}catch{throw Error('Isolated stack unavailable');}
assert.equal(status.API_URL,'http://127.0.0.1:55721');assert.equal(new URL(status.DB_URL).port,'55722');assert.equal(new URL(status.DB_URL).hostname,'127.0.0.1');
const docker=process.env.R7_TEST_DOCKER??join(process.env.LOCALAPPDATA,'Programs/DockerDesktop/resources/bin/docker.exe');
const sql=statement=>execFileSync(docker,['exec','supabase_db_'+project,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-Atc',statement],
 {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
assert.equal(sql('select count(*) from auth.users;'),'0');assert.equal(sql('select count(*) from app_private.abuse_quota_operations;'),'0');
assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261209010000';"),'1');
const root=fileURLToPath(new URL('../',import.meta.url)),hashKey=randomBytes(32).toString('hex');
const mock={
 'server-only':'',
 'next/headers':'export const headers=async()=>fixtureHeaders();',
 '@/lib/supabase/admin':'export const getSupabaseAdminClient=()=>fixtureAdmin();',
 '@/lib/auth/session':'export const getCurrentProfile=()=>fixtureProfile();',
 '@/lib/location/region-matching':"export {matchServiceRegion} from "+JSON.stringify(root+'lib/location/region-match.ts')+";"+
  "export const getServiceRegionMatchRows=async()=>[{id:'b7500000-0000-4000-8000-000000000001',name:'Greater Toronto Area',slug:'on-greater-toronto-area',province_code:'ON',center_latitude:43.65,center_longitude:-79.38,location_match_terms:['Toronto']}];"
};
const built=await build({stdin:{contents:"export {POST} from '@/app/api/location/resolve/route';export {admitLocationSearch} from '@/lib/abuse/location';",resolveDir:root},
 bundle:true,write:false,format:'cjs',platform:'node',tsconfig:root+'tsconfig.json',plugins:[{name:'isolated-infrastructure',setup(builder){
 builder.onResolve({filter:/.*/},args=>Object.hasOwn(mock,args.path)?{path:args.path,namespace:'fixture'}:undefined);
 builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:mock[args.path],loader:'js',resolveDir:root}));
 }}]});
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(status.API_URL,status.SERVICE_ROLE_KEY,options),anonymous=createClient(status.API_URL,status.ANON_KEY,options);
const children=new Set(),actors=[],modified=new Map();let checks=0,upstreamCalls=0,transportFail=false;
const passed=label=>{checks++;console.log('PASS '+label);};
const upstream=http.createServer((req,res)=>{
 upstreamCalls++;
 if(transportFail){transportFail=false;req.socket.destroy();return;}
 res.writeHead(200,{'Content-Type':'application/geo+json','Cache-Control':'no-store'});
 res.end(JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:[-79.38,43.65]},
  properties:{country_code:'ca',state:'Ontario',state_code:'ON',city:'Toronto',street:'Fixture Street'}}]}));
});
await new Promise(done=>upstream.listen(0,'127.0.0.1',done));
const upstreamUrl='http://127.0.0.1:'+upstream.address().port;
function configure(action,scope,window,allowance){
 const key=[action,scope,window].join(':');
 assert.ok(['location_request','location_search','geocoder_call'].includes(action));
 if(!modified.has(key))modified.set(key,Number(sql("select allowance from app_private.abuse_quota_rules where action='"+action+"' and scope='"+scope+"' and metric='count' and window_seconds="+window)));
 sql("select app_private.configure_abuse_quota_allowance('"+action+"','"+scope+"','count',"+window+','+allowance+
  ",(select revision from app_private.abuse_quota_rules where action='"+action+"' and scope='"+scope+"' and metric='count' and window_seconds="+window+
  "),'isolated R7 location fixture');");
}
async function adapter(accountId,token){
 const child=fork(fileURLToPath(new URL('./helpers/r7-location-fixture-process.mjs',import.meta.url)),[],{
  stdio:['ignore','ignore','ignore','ipc'],env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP}});
 children.add(child);
 const ready=await new Promise((done,reject)=>{
  const timer=setTimeout(()=>reject(Error('Fixture failed to start')),10000);child.once('error',reject);
  child.once('message',message=>{clearTimeout(timer);done(message);});
  child.send({bundle:built.outputFiles[0].text,api:status.API_URL,serviceKey:status.SERVICE_ROLE_KEY,anonKey:status.ANON_KEY,
   accountId,token,edgeIp:'203.0.113.77',hashKey,upstream:upstreamUrl});
 });return {child,pid:ready.pid,url:'http://127.0.0.1:'+ready.port};
}
async function alter(instance,values){
 await new Promise(done=>{instance.child.once('message',done);instance.child.send({type:'configure',values});});
}
async function stop(instance){
 await new Promise(done=>{const timer=setTimeout(()=>instance.child.kill(),2000);instance.child.once('exit',()=>{clearTimeout(timer);done();});
 instance.child.send({type:'stop'});});children.delete(instance.child);
}
async function request(instance,body,headers={},path='/api/location/resolve'){
 const response=await fetch(instance.url+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 return {status:response.status,headers:response.headers,body:await response.json()};
}
const body=n=>({mode:'autocomplete',query:'Private fixture address '+n,accountId:'00000000-0000-4000-8000-000000000099',network:'spoofed',operationId:'always-the-same'});
try{
 const email='r7-location-'+randomBytes(8).toString('hex')+'@example.invalid',password=randomBytes(32).toString('hex');
 const created=await admin.auth.admin.createUser({email,password,email_confirm:true});assert.equal(created.error,null);
 const accountId=created.data.user.id;actors.push(accountId);
 const signed=await anonymous.auth.signInWithPassword({email,password});assert.equal(signed.error,null);const token=signed.data.session.access_token;
 configure('location_request','network',60,3);configure('location_search','network',60,2);
 let first=await adapter(accountId,token);const second=await adapter(accountId,token);assert.notEqual(first.pid,second.pid);
 const results=await Promise.all(Array.from({length:6},(_,n)=>request(n%2?first:second,body(n),{
  'x-forwarded-for':'198.51.100.'+(n+1),'x-vercel-forwarded-for':'192.0.2.'+(n+1),'x-vercel-id':'spoof-'+n})));
 assert.equal(results.filter(r=>r.status===200).length,3);assert.equal(results.filter(r=>r.status===429).length,3);assert.equal(upstreamCalls,3);
 for(const limited of results.filter(r=>r.status===429)){
  assert.ok(Number(limited.headers.get('retry-after'))>0);assert.equal(limited.body.error.code,'LOCATION_LIMITED');assert.equal(limited.headers.get('cache-control'),'no-store');
 }
 assert.equal(sql("select count(*) from app_private.abuse_quota_events where action='location_request' and scope='account' and subject='"+accountId+"';"),'3');
 passed('two independent processes enforce the same network limit; spoofed headers/body identities do not move the charge');
 await stop(first);first=await adapter(accountId,token);
 assert.equal((await request(first,body('restart'))).status,429);assert.equal(upstreamCalls,3);
 passed('process restart and repeated caller operation IDs cannot reset or replay free geocoding work');
 const searches=await Promise.all([request(first,{},{} ,'/search-admission'),request(second,{},{} ,'/search-admission'),request(first,{},{} ,'/search-admission')]);
 assert.equal(searches.filter(r=>r.status===200).length,2);assert.equal(searches.filter(r=>r.status===429).length,1);assert.equal(upstreamCalls,3);
 passed('location-filtered directory requests share their own durable limit across processes');
 for(const name of ['admit_location_request','admit_location_search','admit_geocoder_call']){
  const args=name==='admit_geocoder_call'?{}:{target_network_hash:'a'.repeat(64)};
  assert.ok((await anonymous.rpc(name,args)).error);
 }
 passed('direct anonymous Supabase requests cannot issue trusted network or upstream admissions');
 configure('location_request','network',60,100);
 configure('geocoder_call','global',86400,4);
 sql("update app_private.abuse_quota_events set admitted_at=clock_timestamp()-interval '2 seconds' where action='geocoder_call';");
 assert.equal((await request(first,body('last-budget'))).status,200);assert.equal(upstreamCalls,4);
 await alter(second,{accountId:null,edgeIp:'198.51.100.88'});
 const globalDenied=await request(second,{mode:'reverse',latitude:43.65,longitude:-79.38});
 assert.equal(globalDenied.status,429);assert.equal(upstreamCalls,4);
 passed('signed-in and anonymous networks share the upstream budget; blocked work makes zero external calls');
 configure('geocoder_call','global',86400,1000);
 sql("update app_private.abuse_quota_events set admitted_at=clock_timestamp()-interval '2 seconds' where action='geocoder_call';");
 transportFail=true;
 assert.equal((await request(first,body('connection-failure'))).status,503);assert.equal(upstreamCalls,5);
 assert.equal((await request(second,body('legitimate-retry'))).status,200);assert.equal(upstreamCalls,6);
 passed('an upstream connection failure returns a safe error; a legitimate retry has a fresh charged attempt');
 const before=upstreamCalls;await alter(first,{noQuotaStore:true});
 assert.equal((await request(first,body('store-down'))).status,503);assert.equal(upstreamCalls,before);
 await alter(first,{noQuotaStore:false,edgeIp:null});
 assert.equal((await request(first,body('missing-edge'),{'x-forwarded-for':'203.0.113.1'})).status,503);assert.equal(upstreamCalls,before);
 passed('missing shared storage or a missing trusted edge identity fails closed without an upstream call');
 const ledger=sql("select coalesce(json_agg(o)::text,'[]') from app_private.abuse_quota_operations o where action in ('location_request','location_search','geocoder_call');");
 assert.ok(!ledger.includes('Private fixture'));assert.ok(!ledger.includes('203.0.113.77'));
 for(const row of JSON.parse(ledger)){
  assert.deepEqual(Object.keys(row).sort(),['action','admitted_at','cost_units','fingerprint','id','namespace_subject','operation_id']);
  assert.match(row.fingerprint,/^[a-f0-9]{64}$/);assert.match(row.namespace_subject,/^(application|[a-f0-9]{64})$/);
 }
 assert.equal(sql("select count(distinct fingerprint) from app_private.abuse_quota_operations where action='geocoder_call';"),'1');
 passed('quota records retain usage and opaque subjects without exact addresses, coordinates or raw IPs');
 console.log('PASS '+checks+' isolated real HTTP/Auth/database location scenarios; upstream is a loopback fixture');
}finally{
 for(const child of children)await new Promise(done=>{
  const timer=setTimeout(()=>child.kill(),2000);child.once('exit',()=>{clearTimeout(timer);done();});if(child.connected)child.send({type:'stop'});else{clearTimeout(timer);done();}
 });
 await new Promise(done=>upstream.close(done));
 for(const [key,allowance] of modified){const [action,scope,window]=key.split(':');configure(action,scope,Number(window),allowance);}
 sql("delete from app_private.abuse_quota_operations where action in ('location_request','location_search','geocoder_call');");
 for(const id of actors)assert.equal((await admin.auth.admin.deleteUser(id)).error,null);
 assert.equal(sql('select count(*) from auth.users;'),'0');assert.equal(sql('select count(*) from app_private.abuse_quota_operations;'),'0');
}

