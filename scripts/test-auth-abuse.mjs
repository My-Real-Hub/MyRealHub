import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
const workdir=process.argv[2],project='myrealhub-r7-quotas-20261208';
assert.ok(workdir,'Pass the isolated R7 workdir');
const config=readFileSync(join(resolve(workdir),'supabase/config.toml'),'utf8');
assert.ok(config.includes('project_id = "'+project+'"'));assert.match(config,/\[db\.seed\][^\[]*enabled = false/);
assert.match(config,/max_frequency = "1m"/);assert.match(config,/email_sent = 30/);
let status;
try{status=JSON.parse(execFileSync(process.platform==='win32'?'supabase.exe':'supabase',['status','--workdir',workdir,'--output','json'],
 {encoding:'utf8',stdio:['ignore','pipe','pipe']}));}catch{throw Error('Isolated stack unavailable');}
assert.equal(status.API_URL,'http://127.0.0.1:55721');assert.equal(new URL(status.DB_URL).port,'55722');assert.equal(new URL(status.DB_URL).hostname,'127.0.0.1');
const mailUrl=status.MAILPIT_URL||status.INBUCKET_URL;assert.equal(new URL(mailUrl).origin,'http://127.0.0.1:55724');
const docker=process.env.R7_TEST_DOCKER??join(process.env.LOCALAPPDATA,'Programs/DockerDesktop/resources/bin/docker.exe');
const sql=statement=>execFileSync(docker,['exec','supabase_db_'+project,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-Atc',statement],
 {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
assert.equal(sql('select count(*) from auth.users;'),'0');
assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261209010000';"),'1');
const env=JSON.parse(execFileSync(docker,['inspect','supabase_auth_'+project],{encoding:'utf8',stdio:['ignore','pipe','pipe']}))[0].Config.Env;
const settings=Object.fromEntries(env.map(entry=>{const p=entry.indexOf('=');return [entry.slice(0,p),entry.slice(p+1)];}));
assert.equal(settings.GOTRUE_RATE_LIMIT_EMAIL_SENT,'30');
assert.ok(['1m','1m0s','60s'].includes(settings.GOTRUE_SMTP_MAX_FREQUENCY));
assert.equal(settings.GOTRUE_MAILER_AUTOCONFIRM,'false');assert.equal(settings.GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED,'false');
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(status.API_URL,status.SERVICE_ROLE_KEY,options),client=createClient(status.API_URL,status.ANON_KEY,options);
const run=randomBytes(8).toString('hex'),email='r7-auth-'+run+'@example.invalid',changedEmail='r7-auth-change-'+run+'@example.invalid';
const password=randomBytes(24).toString('hex'),newPassword=randomBytes(24).toString('hex');
let actorId,checks=0,nativeOrigin=status.API_URL,nativeContainer=null,edgeServer=null;const mailIds=new Set();
const passed=label=>{checks++;console.log('PASS '+label);};
async function messages(){
 const response=await fetch(mailUrl+'/api/v1/messages?limit=200');assert.equal(response.status,200);
 const list=(await response.json()).messages??[];
 return list.filter(item=>item.To?.some(to=>[email,changedEmail].includes(to.Address)));
}
async function mailLink(address,seen=new Set()){
 for(let i=0;i<40;i++){
  for(const item of await messages()){
   mailIds.add(item.ID);if(seen.has(item.ID)||!item.To?.some(to=>to.Address===address))continue;
   const detail=await (await fetch(mailUrl+'/api/v1/message/'+item.ID)).json();
   const match=(detail.HTML||'').match(/<a\b[^>]*href=["']([^"']+)["']/i);
   if(match){seen.add(item.ID);return new URL(match[1].replaceAll('&amp;','&'));}
  }
  await new Promise(done=>setTimeout(done,100));
 }
 throw Error('Expected mail did not reach the isolated mail catcher');
}
async function verify(link,type){
 const origin=link.origin;
 assert.ok([status.API_URL,'http://localhost:3000'].includes(origin));
 const hash=link.searchParams.get('token_hash')??link.searchParams.get('token');
 assert.ok(hash);const verifier=createClient(status.API_URL,status.ANON_KEY,options);
 const result=await verifier.auth.verifyOtp({token_hash:hash,type});return {result,verifier};
}
async function raw(path,body,extra={}){
 const response=await fetch(nativeOrigin+'/auth/v1/'+path,{method:'POST',headers:{apikey:status.ANON_KEY,'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
 return {status:response.status,body:await response.json()};
}
async function burst(path,makeBody){
 const results=await Promise.all(Array.from({length:45},(_,n)=>raw(path,makeBody(n),{'sb-forwarded-for':'203.0.113.'+(n+1)})));
 const limited=results.some(r=>r.status===429&&(r.body.error_code??r.body.code)==='over_request_rate_limit');
 if(!limited)console.log(JSON.stringify({endpoint:path.split('?')[0],statuses:results.reduce((counts,r)=>(counts[r.status]=(counts[r.status]??0)+1,counts),{}),codes:[...new Set(results.map(r=>r.body.error_code??r.body.code))]}));
 assert.ok(limited,'Direct Auth must apply its own IP quota despite changing untrusted forwarding headers');
 assert.ok(results.every(r=>r.status!==200),'Invalid verification/login attempts cannot succeed');
}

const contextHost=JSON.parse(execFileSync(docker,['context','inspect','--format','{{json .Endpoints.docker.Host}}'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim());
assert.ok(contextHost.startsWith('npipe:'));
const socketPath='\\\\.\\pipe\\'+contextHost.split('/').filter(Boolean).at(-1);
async function dockerApi(method,path,body){
 return new Promise((done,reject)=>{
  const payload=body===undefined?null:JSON.stringify(body);
  const request=http.request({socketPath,path,method,headers:payload?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}:{}},response=>{
   const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>{
    if(response.statusCode>=400){reject(Error('Isolated Docker fixture request failed: HTTP '+response.statusCode));return;}
    const text=Buffer.concat(chunks).toString();done(text?JSON.parse(text):{});
   });
  });request.on('error',()=>reject(Error('Isolated Docker fixture unavailable')));if(payload)request.write(payload);request.end();
 });
}
async function startNativeFixture(){
 const original=await dockerApi('GET','/containers/supabase_auth_'+project+'/json');
 const network=Object.keys(original.NetworkSettings.Networks).find(name=>name==='supabase_network_'+project);assert.ok(network);
 const originalEnv=original.Config.Env.filter(value=>!value.startsWith('GOTRUE_RATE_LIMIT_HEADER='));
 const created=await dockerApi('POST','/containers/create?name=myrealhub-r7-native-auth-fixture',{
  Image:original.Config.Image,Entrypoint:original.Config.Entrypoint,Cmd:original.Config.Cmd,
  Env:[...originalEnv,'GOTRUE_RATE_LIMIT_HEADER=X-R7-Trusted-Peer'],
  ExposedPorts:{'9999/tcp':{}},Labels:{'myrealhub.r7.fixture':'native-auth-abuse'},
  HostConfig:{NetworkMode:network,Binds:original.HostConfig.Binds??[],
   PortBindings:{'9999/tcp':[{HostIp:'127.0.0.1',HostPort:'55727'}]}}
 });
 nativeContainer=created.Id;assert.ok(nativeContainer);await dockerApi('POST','/containers/'+nativeContainer+'/start');
 let ready=false;
 for(let n=0;n<80;n++){try{ready=(await fetch('http://127.0.0.1:55727/health')).ok;}catch{}if(ready)break;await new Promise(done=>setTimeout(done,100));}
 assert.ok(ready,'Isolated native Auth fixture must become healthy');
 edgeServer=http.createServer(async(req,res)=>{
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const incoming={...req.headers};delete incoming.host;delete incoming['content-length'];
   // Simulate the managed trusted edge; clients cannot choose this header.
   incoming['x-r7-trusted-peer']='127.0.0.1';delete incoming['x-forwarded-for'];delete incoming['x-real-ip'];
   const response=await fetch('http://127.0.0.1:55727'+req.url.replace(/^\/auth\/v1/,''),{
    method:req.method,headers:incoming,body:Buffer.concat(chunks),redirect:'manual'});
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(503);res.end('{}');}
 });
 await new Promise(done=>edgeServer.listen(0,'127.0.0.1',done));
 nativeOrigin='http://127.0.0.1:'+edgeServer.address().port;
}

try{
 const signup=await client.auth.signUp({email,password,options:{data:{role:'user'},emailRedirectTo:'http://localhost:3000/auth/callback'}});
 assert.equal(signup.error,null);actorId=signup.data.user.id;assert.equal(signup.data.session,null);
 assert.equal((await client.auth.signInWithPassword({email,password})).error?.code,'email_not_confirmed');
 const first=await mailLink(email),seen=new Set(mailIds),beforeResend=(await messages()).length;
 const limited=await client.auth.resend({type:'signup',email});
 assert.ok(limited.error===null||limited.error.status===429);
 assert.equal((await messages()).length,beforeResend);
 passed('direct signup requires confirmation and immediate resend cannot send another email');
 sql("update auth.users set confirmation_sent_at=clock_timestamp()-interval '61 seconds' where id='"+actorId+"'::uuid;");
 assert.equal((await client.auth.resend({type:'signup',email})).error,null);
 const resent=await mailLink(email,seen);assert.notEqual(resent.search,first.search);
 const confirmed=await verify(resent,'signup');assert.equal(confirmed.result.error,null);
 assert.equal((await client.auth.signInWithPassword({email,password})).error,null);
 passed('a legitimate resend after the cooldown creates a fresh valid confirmation and enables login');
 assert.equal((await client.auth.resetPasswordForEmail(email)).error,null);
 const recoverySeen=new Set((await messages()).map(m=>m.ID));
 const immediate=await client.auth.resetPasswordForEmail(email);assert.ok(immediate.error===null||immediate.error.status===429);
 assert.equal((await messages()).length,recoverySeen.size);
 sql("update auth.users set recovery_sent_at=clock_timestamp()-interval '61 seconds' where id='"+actorId+"'::uuid;");
 assert.equal((await client.auth.resetPasswordForEmail(email)).error,null);
 const recovery=await mailLink(email,recoverySeen),reset=await verify(recovery,'recovery');assert.equal(reset.result.error,null);
 assert.equal((await reset.verifier.auth.updateUser({password:newPassword})).error,null);
 assert.equal((await client.auth.signInWithPassword({email,password})).error?.code,'invalid_credentials');
 assert.equal((await client.auth.signInWithPassword({email,password:newPassword})).error,null);
 passed('recovery cooldown blocks repeat mail; eligible recovery accepts the new password and rejects the old one');
 const beforeChange=new Set((await messages()).map(m=>m.ID));
 assert.equal((await client.auth.updateUser({email:changedEmail})).error,null);
 const oldLink=await mailLink(email,beforeChange),newLink=await mailLink(changedEmail,beforeChange);
 const changeCount=(await messages()).length;
 const repeat=await client.auth.updateUser({email:changedEmail});assert.ok(repeat.error===null||repeat.error.status===429||repeat.error.status===422);
 assert.equal((await messages()).length,changeCount);
 assert.equal((await admin.auth.admin.getUserById(actorId)).data.user.email,email);
 const partial=await verify(oldLink,'email_change');assert.equal(partial.result.error,null);
 assert.equal((await admin.auth.admin.getUserById(actorId)).data.user.email,email);
 const completed=await verify(newLink,'email_change');assert.equal(completed.result.error,null);
 assert.equal((await client.auth.signInWithPassword({email:changedEmail,password:newPassword})).error,null);
 passed('secure email changes retain both confirmations and repeated requests cannot amplify email');
 const refresh=await client.auth.refreshSession();assert.equal(refresh.error,null);assert.ok(refresh.data.session);
 assert.equal((await client.auth.getUser()).data.user.email,changedEmail);
 assert.equal((await anonymousCall()).status,422);
 passed('valid sessions still refresh and native anonymous sign-in remains disabled');
 await startNativeFixture();
 const beforeAbuse=(await messages()).length;
 await burst('token?grant_type=password',n=>({email:'absent-'+run+'-'+n+'@example.invalid',password:'synthetic-invalid-password'}));
 passed('direct password attempts hit native IP throttling despite spoofed forwarding headers');
 await burst('verify',()=>({token_hash:randomBytes(32).toString('hex'),type:'signup'}));
 passed('direct verification attempts hit native verification throttling without a frontend gate');
 const recoveryBurst=await Promise.all(Array.from({length:45},(_,n)=>raw('recover',{email:'absent-recover-'+run+'-'+n+'@example.invalid'},
  {'sb-forwarded-for':'198.51.100.'+(n+1)})));
 assert.ok(recoveryBurst.some(r=>r.status===429&&(r.body.error_code??r.body.code)==='over_request_rate_limit'));
 assert.equal((await messages()).length,beforeAbuse);
 assert.equal(sql('select count(*) from auth.users;'),'1');
 passed('direct recovery abuse is throttled without emitting mail or creating accounts');
 console.log('PASS '+checks+' isolated native Auth scenarios; no app pages or external emails');
}finally{
 if(edgeServer)await new Promise(done=>edgeServer.close(done));
 if(nativeContainer)await dockerApi('DELETE','/containers/'+nativeContainer+'?force=true');
 for(const item of await messages())mailIds.add(item.ID);
 if(actorId)assert.equal((await admin.auth.admin.deleteUser(actorId)).error,null);
 if(mailIds.size)await fetch(mailUrl+'/api/v1/messages',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({IDs:[...mailIds]})});
 assert.equal(sql('select count(*) from auth.users;'),'0');
}
function anonymousCall(){return raw('signup',{});}

