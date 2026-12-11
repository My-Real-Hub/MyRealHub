import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium, expect as baseExpect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

// Actual inbox UI -> actual refresh route/actions -> local Auth/PostgREST/SQL.
// Framework session/cache transport is explicit test infrastructure. No live site.
const workdir=process.argv[2],project='myrealhub-r8-inbox-20261210',root=process.cwd();
const expect=baseExpect.configure({timeout:25_000});
assert.ok(workdir,'Pass the dedicated R8 isolated workdir');
assert.match(readFileSync(join(resolve(workdir),'supabase/config.toml'),'utf8'),new RegExp('project_id = "'+project+'"'));
const cli=join(process.env.USERPROFILE,'scoop/shims/supabase.exe');
const status=JSON.parse(execFileSync(cli,['status','--workdir',workdir,'--output','json'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));
assert.equal(status.API_URL,'http://127.0.0.1:55821');assert.equal(new URL(status.DB_URL).port,'55822');
const docker=join(process.env.LOCALAPPDATA,'Programs/DockerDesktop/resources/bin/docker.exe');
const sql=statement=>execFileSync(docker,['exec','supabase_db_'+project,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-Atc',statement],
 {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const quote=id=>{assert.match(id,/^[0-9a-f-]{36}$/);return "'"+id+"'::uuid"};
assert.equal(sql('select count(*) from auth.users;'),'0');
assert.equal(sql('select count(*) from app_private.abuse_quota_operations;'),'0');
assert.equal(sql("select count(*) from supabase_migrations.schema_migrations where version='20261210020000';"),'1');
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(status.API_URL,status.SERVICE_ROLE_KEY,options),actors=[],sessions=new Map(),events=[];
const scope=new AsyncLocalStorage();
globalThis.__r8fixture={profile:()=>scope.getStore()?.profile??null,client:()=>{const current=scope.getStore();assert.ok(current);return current.client}};
const require=createRequire(import.meta.url),run=randomBytes(8).toString('hex');
async function actor(role){
 const email='r8-refresh-'+run+'-'+randomUUID()+'@example.invalid',password=randomBytes(32).toString('hex');
 const created=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{role}});
 assert.equal(created.error,null);actors.push(created.data.user.id);
 const client=createClient(status.API_URL,status.ANON_KEY,options);
 assert.equal((await client.auth.signInWithPassword({email,password})).error,null);
 const key=randomBytes(32).toString('hex'),profile={id:created.data.user.id,role,email,fullName:'R8 fixture '+role};
 const session={key,profile,client};sessions.set(key,session);return session;
}
const mocks={
 'server-only':'',
 'next/cache':'export const revalidatePath=()=>{};',
 '@/lib/auth/session':'export const getCurrentProfile=async()=>globalThis.__r8fixture.profile();',
 '@/lib/supabase/server':'export const getServerSupabaseClient=async()=>globalThis.__r8fixture.client();',
};
const serverBundle=await build({stdin:{contents:`
 export {POST} from '@/app/api/messages/inbox/refresh/route';
 export {getConsumerConversationCenterData,getProviderConversationCenterData} from '@/lib/messages';
 export * as inbox from '@/app/messages/inbox-actions';
 export * as writes from '@/app/messages/actions';
 `,loader:'ts',resolveDir:root},bundle:true,write:false,platform:'node',format:'cjs',tsconfig:join(root,'tsconfig.json'),
 plugins:[{name:'local-session-boundary',setup(builder){
  builder.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'fixture'}:undefined);
  builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'js',contents:mocks[args.path]}));
 }}]});
const compiled={exports:{}};new Function('require','module','exports',serverBundle.outputFiles[0].text)(require,compiled,compiled.exports);
const app=compiled.exports;
const browserBundle=await build({stdin:{contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {ConversationCenter} from '@/components/messages/conversation-center';
 fetch('/initial').then(response=>response.json()).then(data=>{
  createRoot(document.getElementById('root')).render(<ConversationCenter appearance="workspace" data={data}/>);
 });
 `,loader:'tsx',resolveDir:root},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
 tsconfig:join(root,'tsconfig.json'),define:{'process.env.NODE_ENV':'"development"'},
 plugins:[{name:'local-action-transport',setup(builder){
  builder.onResolve({filter:/^@\/app\/messages\/(inbox-actions|actions)$/},args=>({path:args.path.endsWith('inbox-actions')?'inbox':'writes',namespace:'fixture'}));
  builder.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'fixture'}));
  builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'js',resolveDir:root,contents:args.path==='link'
   ?"import React from 'react';export default props=>React.createElement('a',props,props.children);"
   :"const call=(name,input)=>fetch('/action/"+args.path+"/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}).then(r=>r.json());"+
    (args.path==='inbox'
     ?"export const loadInboxPage=input=>call('loadInboxPage',input);export const loadInboxThread=input=>call('loadInboxThread',input);export const openInboxThread=input=>call('openInboxThread',input);"
     :"export const sendConversationMessage=input=>call('sendConversationMessage',input);export const updateConversationStatus=input=>call('updateConversationStatus',input);export const recoverConversationWrite=input=>call('recoverConversationWrite',input);")
  }));
 }}]});
const css=readdirSync('.next/static/chunks').filter(name=>name.endsWith('.css')).map(name=>readFileSync(join('.next/static/chunks',name),'utf8')).join('\n')+
 '\n*{font-family:Arial,sans-serif!important}#root{max-width:1280px;margin:auto;padding:20px}[role=log]{height:340px}';
let browser,server,checks=0;
const debugPages=[],browserErrors=[];
const pass=label=>{checks++;console.log('PASS '+label)};
async function body(request){let text='';for await(const bytes of request){text+=bytes;assert.ok(text.length<16384)}return text}
try{
 const customer=await actor('user'),provider=await actor('provider'),listing=randomUUID(),inquiry=randomUUID();
 sql("insert into public.provider_profiles(id,user_id,business_name,slug,status) values("+quote(listing)+","+quote(provider.profile.id)+",'R8 fixture provider','r8-refresh-"+run+"','active');");
 sql("insert into public.contact_requests(id,provider_profile_id,sender_user_id,sender_name,sender_email,subject,message,created_at) values("+
  quote(inquiry)+","+quote(listing)+","+quote(customer.profile.id)+",'R8 fixture customer','fixture@example.invalid','R8 refresh fixture','Initial inquiry',now()-interval '3 hours');");
 sql("insert into public.contact_request_messages(contact_request_id,sender_user_id,sender_name_snapshot,body,created_at) select "+
  quote(inquiry)+","+quote(provider.profile.id)+",'R8 fixture provider','Historical reply '||n,now()-interval '2 hours'+n*interval '1 second' from generate_series(1,60) n;");
 const providerProfile={id:listing,business_name:'R8 fixture provider',display_name:null,profile_image_url:null};
 server=createServer(async(request,response)=>{
  try{
   const url=new URL(request.url,'http://127.0.0.1'),key=request.headers.cookie?.match(/(?:^|;\s*)r8_fixture=([^;]+)/)?.[1],current=sessions.get(key);
   await scope.run(current,async()=>{
    const json=(data,code=200)=>{response.writeHead(code,{'Content-Type':'application/json','Cache-Control':'private, no-store'});response.end(JSON.stringify(data))};
    if(url.pathname==='/'){response.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});response.end('<!doctype html><html><head><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js" defer></script></body></html>');return}
    if(url.pathname==='/fixture.js'){response.writeHead(200,{'Content-Type':'application/javascript'});response.end(browserBundle.outputFiles[0].text);return}
    if(url.pathname==='/fixture.css'){response.writeHead(200,{'Content-Type':'text/css'});response.end(css);return}
    if(url.pathname==='/api/messages/inbox/refresh'){
     const text=await body(request);events.push({kind:'refresh',actor:current?.profile.role??'none',input:JSON.parse(text)});
     const result=await app.POST(new Request(origin+url.pathname,{method:'POST',headers:request.headers,body:text}));
     response.writeHead(result.status,Object.fromEntries(result.headers));response.end(await result.text());return;
    }
    if(!current){json({status:'error',message:'Sign in'},401);return}
    if(url.pathname==='/initial'){
     json(current.profile.role==='provider'?await app.getProviderConversationCenterData({profile:current.profile,providerProfile,selectedConversationId:inquiry})
      :await app.getConsumerConversationCenterData({profile:current.profile,selectedConversationId:inquiry}));return;
    }
    const action=url.pathname.match(/^\/action\/(inbox|writes)\/(\w+)$/);
    const allowed=action&&(action[1]==='inbox'?['loadInboxPage','loadInboxThread','openInboxThread']:['sendConversationMessage','updateConversationStatus','recoverConversationWrite']).includes(action[2]);
    if(allowed){json(await app[action[1]][action[2]](JSON.parse(await body(request))));return}
    json({status:'error'},404);
   });
  }catch{response.writeHead(500,{'Content-Type':'application/json'});response.end('{"status":"error","message":"Local fixture request failed"}')}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 assert.equal((await fetch(origin+'/api/messages/inbox/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'consumer'})})).status,401);
 browser=await chromium.launch({headless:true});
 const contexts=await Promise.all([customer,provider].map(async actor=>{
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.addCookies([{name:'r8_fixture',value:actor.key,url:origin,httpOnly:true,sameSite:'Strict'}]);
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage();page.setDefaultTimeout(25_000);await page.goto(origin);
   page.on('pageerror',error=>browserErrors.push(error.message));
   debugPages.push(page);
  await expect(page.getByRole('button',{name:'Send message',exact:true})).toBeEnabled();return {context,page};
 }));
 const c=contexts[0].page,p=contexts[1].page;
 const reply=page=>page.getByRole('textbox',{name:'Reply',exact:true});
 const send=page=>page.getByRole('button',{name:'Send message',exact:true});
 const markers=()=>sql("select md5(string_agg(id::text||coalesce(provider_last_read_at::text,'')||coalesce(sender_last_read_at::text,''),',' order by id)) from public.contact_requests;");
 await c.getByRole('button',{name:'Load older messages',exact:true}).click();
 await expect(c.getByRole('log').getByText(/^Historical reply \d+$/)).toHaveCount(60);
 await reply(c).fill('Keep this customer draft');await reply(c).focus();
 await reply(c).evaluate(el=>el.setSelectionRange(8,8));
 await c.getByRole('log').evaluate(el=>{el.scrollTop=120});
 const anchor=await c.getByRole('log').evaluate(el=>{
  const top=el.getBoundingClientRect().top,node=[...el.querySelectorAll('[data-message-id]')].find(node=>node.getBoundingClientRect().bottom>top);
  return {id:node.dataset.messageId,offset:node.getBoundingClientRect().top-top};
 });
 await reply(p).fill('Reply from provider browser');await send(p).click();await expect(reply(p)).toHaveValue('');
 const before=markers();
 await expect(c.getByRole('log').getByText('Reply from provider browser',{exact:true})).toHaveCount(1);
 await expect(reply(c)).toHaveValue('Keep this customer draft');
 assert.equal(await reply(c).evaluate(el=>el.selectionStart),8);
 const offset=await c.getByRole('log').evaluate((el,id)=>{
  const node=[...el.querySelectorAll('[data-message-id]')].find(node=>node.dataset.messageId===id);
  return node.getBoundingClientRect().top-el.getBoundingClientRect().top;
 },anchor.id);
 assert.ok(Math.abs(offset-anchor.offset)<=2);assert.equal(markers(),before);
 pass('provider reply reaches the other open browser automatically without changing its draft, caret, reading anchor or read markers');
 await c.getByRole('button',{name:/new message.*Show latest/}).click();
 assert.ok(await c.getByRole('log').evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<=2));
 pass('the new-message control moves to the latest reply only when explicitly selected');
 await reply(p).fill('Keep this provider draft');await p.getByText('More inquiry actions',{exact:true}).click();
 const note=p.getByRole('textbox',{name:'Optional rejection note',exact:true});await note.fill('Keep this rejection note');
 await reply(c).fill('Reply from customer browser');await send(c).click();await expect(reply(c)).toHaveValue('');
 const afterCustomerSend=markers();
 await expect(p.getByRole('log').getByText('Reply from customer browser',{exact:true})).toHaveCount(1);
 await expect(reply(p)).toHaveValue('Keep this provider draft');await expect(note).toHaveValue('Keep this rejection note');
 assert.equal(markers(),afterCustomerSend);
 pass('customer replies reach the provider session once while its reply and rejection-note drafts stay intact');
 await contexts[0].context.setOffline(true);await reply(c).fill('Offline draft');
 const offlineRequests=events.filter(e=>e.actor==='user'&&e.kind==='refresh').length;
 await reply(p).fill('Reply while customer is offline');await send(p).click();await expect(reply(p)).toHaveValue('');
 assert.equal(events.filter(e=>e.actor==='user'&&e.kind==='refresh').length,offlineRequests);
 await contexts[0].context.setOffline(false);
 await expect(c.getByRole('log').getByText('Reply while customer is offline',{exact:true})).toHaveCount(1);
 await expect(reply(c)).toHaveValue('Offline draft');
 pass('offline pauses delivery checks and reconnect catches up automatically without clearing the draft');
 sql("insert into public.contact_request_messages(contact_request_id,sender_user_id,sender_name_snapshot,body,created_at) select "+
  quote(inquiry)+","+quote(provider.profile.id)+",'R8 fixture provider','R8 gap '||n,now()+n*interval '1 microsecond' from generate_series(1,171) n;");
 const afterGapInsert=markers();
 await expect(c.getByRole('log').getByText(/^R8 gap \d+$/)).toHaveCount(171);
 await expect(reply(c)).toHaveValue('Offline draft');
 assert.ok(events.some(e=>e.actor==='user'&&e.input.before));
 assert.equal(markers(),afterGapInsert);assert.equal(sql('select count(*) from app_private.inquiry_email_jobs;'),'0');
 await c.getByRole('button',{name:'Refresh messages',exact:true}).click();
 await expect(c.getByRole('button',{name:'Refresh messages',exact:true})).toBeEnabled();
 await expect(c.getByRole('log').getByText(/^R8 gap \d+$/)).toHaveCount(171);
 pass('a 171-reply gap resumes across bounded requests with no missing or duplicate messages and no email work');
 await c.screenshot({path:'audit-artifacts/r8/checkpoint3/customer-refreshed.png',fullPage:true});
 await p.screenshot({path:'audit-artifacts/r8/checkpoint3/provider-refreshed.png',fullPage:true});
 assert.deepEqual(browserErrors,[]);
 writeFileSync('audit-artifacts/r8/checkpoint3/cross-browser-result.json',JSON.stringify({checks,
  frameworkBoundary:'Actual components, refresh route, read/write actions and local Auth/PostgREST/SQL; explicit fixture session/cache/action transport',
  isolatedProject:project,liveWebsiteRequests:false,emailSent:false,refreshRequests:events.filter(e=>e.kind==='refresh').length,
  resumedRequests:events.filter(e=>e.input.before).length,browserErrors:browserErrors.length},null,2));
 console.log('PASS '+checks+' two-session R8 scenarios against the isolated database; no live website or inbox email');
}catch(error){
 const debug=[];
 for(const page of debugPages) debug.push(await page.evaluate(()=>({visibility:document.visibilityState,
  online:navigator.onLine,text:document.body.innerText.slice(0,1600)})).catch(()=>({closed:true})));
 writeFileSync('audit-artifacts/r8/checkpoint3/cross-browser-debug.json',JSON.stringify({events,debug},null,2));
 throw error;
}finally{
 await browser?.close();
 if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
 if(actors.length)sql('delete from app_private.abuse_quota_operations where namespace_subject in ('+actors.map(id=>quote(id)+'::text').join(',')+');');
 for(const id of actors)assert.equal((await admin.auth.admin.deleteUser(id)).error,null);
 for(const table of ['auth.users','public.profiles','public.provider_profiles','public.contact_requests','public.contact_request_messages',
  'app_private.abuse_quota_operations','app_private.abuse_quota_events','app_private.conversation_write_receipts','app_private.inquiry_email_jobs'])
  assert.equal(sql('select count(*) from '+table+';'),'0','Isolated cleanup '+table);
 delete globalThis.__r8fixture;
}
