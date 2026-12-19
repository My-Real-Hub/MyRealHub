import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, expect, type Browser, type Page } from "@playwright/test";

const root=fileURLToPath(new URL("../../",import.meta.url));
let browser:Browser|undefined,bundle="";
const source=`
import React from 'react';import {createRoot} from 'react-dom/client';
import {ConversationCenter} from '@/components/messages/conversation-center';
const rid=n=>'e1870000-0000-4000-8000-'+String(n).padStart(12,'0');
const mid=n=>'e1870000-0000-4000-8100-'+String(n).padStart(12,'0');
const at='2026-12-10T12:00:00.123456+00:00';
window.__mode='consumer';window.__last=60;window.__online=true;window.__hidden=false;window.__archived=false;
window.__calls=[];window.__aborted=0;window.__opens=0;
Object.defineProperty(navigator,'onLine',{get:()=>window.__online,configurable:true});
Object.defineProperty(document,'visibilityState',{get:()=>window.__hidden?'hidden':'visible',configurable:true});
const summary=n=>({id:n===1&&window.__rep?window.__rep:rid(n),threadKey:window.__mode==='provider'?'p:'+String(n).padStart(64,'0'):'c:'+rid(n),
 providerProfileId:rid(900),requestCount:1,subject:'Inquiry '+n,status:window.__archived?'archived':'new',
 deliveryMethod:'in_app',emailDeliveryStatus:'not_requested',emailDeliveryError:null,createdAt:at,updatedAt:at,lastMessageAt:at,
 providerLastReadAt:null,senderLastReadAt:null,preview:'Preview',unread:window.__last>60,lastSenderUserId:null,
 participant:{name:'Participant '+n,subtitle:null,avatarUrl:null,href:null},
 senderContact:window.__mode==='provider'?{email:'fixture@example.invalid',phone:null}:null});
const message=n=>({id:mid(n),contactRequestId:rid(1),senderUserId:null,senderName:'Fixture sender',senderEmail:null,
 senderAvatarUrl:null,body:n===window.__own?'Saved own reply':(n>60?'Incoming reply ':'History reply ')+n,createdAt:at,isOwn:n===window.__own});
const thread=(before=null,n=1)=>{
 const end=before?Number(before.id.slice(-12))-1:window.__last,first=Math.max(1,end-49);
 return {summary:summary(n),pageSize:50,hasOlder:first>1,nextCursor:first>1?{id:mid(first),createdAt:at}:null,
 messages:Array.from({length:Math.max(0,end-first+1)},(_,i)=>message(first+i))};
};
const page=input=>({mode:window.__mode,page:input.page,pageSize:25,totalCount:26,totalConversations:26,unreadCount:window.__last>60?1:0,
 items:Array.from({length:input.page===1?25:1},(_,i)=>summary(i+(input.page===1?1:26)))});
window.__page=async input=>({status:'success',page:page(input)});
window.__open=async input=>{window.__opens++;const result=thread(null,Number(input.conversationId.slice(-12)));result.summary.unread=false;return {status:'success',thread:result}};
window.__older=async input=>({status:'success',thread:thread(input.before)});
window.__refresh=async(input,signal)=>{
 window.__calls.push(input);
 signal.addEventListener('abort',()=>window.__aborted++);
 const threads=[];let before=input.before,hasGap;
 do{const next=thread(before);threads.push(next);before=next.nextCursor;
  hasGap=Boolean(input.after&&next.hasOlder&&Number(next.messages[0].id.slice(-12))>Number(input.after.id.slice(-12)));
 }while(hasGap&&threads.length<3);
 const result=window.__error?{status:'error',expired:Boolean(window.__expired),message:'Refresh unavailable. Your draft is still here.'}:
  {status:'success',page:page(input),threads,hasGap};
 return (window.__hold||(window.__holdContinuation&&input.before))?await new Promise(resolve=>window.__release=()=>resolve(result)):result;
};
window.__write=async input=>{window.__writeInput=input;window.__last++;window.__own=window.__last;
 return {status:'success',writeOutcome:'saved',message:'Message saved.',thread:thread()}};
const storage=new Map();Object.defineProperty(window,'sessionStorage',{value:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},configurable:true});
let operation=0;Object.defineProperty(window.crypto,'randomUUID',{value:()=>rid(1000+(++operation)),configurable:true});
Object.defineProperty(window.crypto,'subtle',{value:{digest:async(_,bytes)=>{const out=new Uint8Array(32);bytes.forEach((b,i)=>out[i%32]=(out[i%32]+b)%256);return out.buffer}},configurable:true});
const instance=createRoot(document.getElementById('root'));window.__mount=()=>instance.render(<ConversationCenter appearance="workspace" data={{
 mode:window.__mode,viewer:{id:rid(999),name:'Fixture viewer',email:null,avatarUrl:null},inbox:page({page:1}),
 selectedThread:thread(),total:26,unreadCount:0,errorMessage:null}}/>);
window.__unmount=()=>instance.unmount();
`;
before(async()=>{
 const result=await build({stdin:{contents:source,loader:"tsx",resolveDir:root},bundle:true,write:false,format:"iife",platform:"browser",
  jsx:"automatic",tsconfig:root+"tsconfig.json",define:{"process.env.NODE_ENV":'"development"'},
  plugins:[{name:"offline-refresh",setup(builder){
   builder.onResolve({filter:/^@\/app\/messages\/(inbox-actions|actions)$/},args=>({path:args.path.endsWith("inbox-actions")?"inbox":"writes",namespace:"fixture"}));
   builder.onResolve({filter:/^@\/lib\/messages\/refresh-client$/},()=>({path:"refresh",namespace:"fixture"}));
   builder.onResolve({filter:/^next\/link$/},()=>({path:"link",namespace:"fixture"}));
   builder.onLoad({filter:/.*/,namespace:"fixture"},args=>({loader:"js",resolveDir:root,contents:args.path==="refresh"
    ?"export const fetchInboxRefresh=(...args)=>window.__refresh(...args);"
    :args.path==="inbox"?"export const loadInboxPage=input=>window.__page(input);export const openInboxThread=input=>window.__open(input);export const loadInboxThread=input=>window.__older(input);"
    :args.path==="writes"?"export const sendConversationMessage=input=>window.__write(input);export const updateConversationStatus=input=>window.__write(input);export const recoverConversationWrite=async()=>({status:'not_found'});"
    :"import React from 'react';export default props=>React.createElement('a',props,props.children);"}));
  }}]});
 bundle=result.outputFiles[0].text;browser=await chromium.launch({headless:true});
});
after(async()=>{await browser?.close()});
async function fixture(run:(page:Page)=>Promise<void>,provider=false){
 assert.ok(browser);const page=await browser.newPage(),errors:string[]=[],requests:string[]=[];
 page.on("pageerror",error=>errors.push(error.message));page.on("request",request=>requests.push(request.url()));
 await page.route("**/*",route=>route.abort());
 try{
  await page.clock.install();await page.setContent("<!doctype html><html><head><style>[role=log]{height:260px;overflow:auto}[data-message-id]{min-height:65px}textarea{display:block}</style></head><body><div id='root'></div></body></html>");
  await page.addScriptTag({content:bundle});if(provider)await page.evaluate("window.__mode='provider'");
  await page.evaluate("window.__mount()");await page.clock.runFor(1);
  await expect.poll(()=>page.evaluate("window.__opens")).toBe(1);
  await expect(page.getByRole("button",{name:"Send message",exact:true})).toBeEnabled();
  await run(page);assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);assert.equal(page.url(),"about:blank");
 }finally{await page.close()}
}
const reply=(page:Page)=>page.getByRole("textbox",{name:"Reply",exact:true});
const refresh=(page:Page)=>page.getByRole("button",{name:"Refresh messages",exact:true});
const log=(page:Page)=>page.getByRole("log");

test("automatic refresh preserves a focused draft/caret and keeps the reader's anchor",async()=>{
 await fixture(async page=>{
  await reply(page).fill("Keep draft and caret");await reply(page).focus();await reply(page).evaluate(el=>(el as HTMLTextAreaElement).setSelectionRange(5,5));
  await log(page).evaluate(el=>{el.scrollTop=100});const top=await log(page).evaluate(el=>el.scrollTop);
  await page.evaluate("window.__last=61");await page.clock.runFor(15_000);
  await expect(log(page).getByText("Incoming reply 61",{exact:true})).toHaveCount(1);
  await expect(reply(page)).toHaveValue("Keep draft and caret");await expect(reply(page)).toBeFocused();
  assert.equal(await reply(page).evaluate(el=>(el as HTMLTextAreaElement).selectionStart),5);assert.equal(await log(page).evaluate(el=>el.scrollTop),top);
  await expect(page.getByRole("button",{name:/1 new message.*Show latest/})).toBeVisible();
  assert.equal(await page.evaluate("window.__opens"),1);
 });
});
test("a reader already at the bottom follows new replies; Show latest is an explicit jump otherwise",async()=>{
 await fixture(async page=>{
  await log(page).evaluate(el=>{el.scrollTop=el.scrollHeight});await page.evaluate("window.__last=61");await refresh(page).click();
  await expect(log(page).getByText("Incoming reply 61",{exact:true})).toHaveCount(1);
  assert.ok(await log(page).evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<=2));
  await log(page).evaluate(el=>{el.scrollTop=0});await page.evaluate("window.__last=62");await refresh(page).click();
  await page.getByRole("button",{name:/new message.*Show latest/}).click();
  assert.ok(await log(page).evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<=2));
 });
});
test("hidden/offline tabs make no refresh attempts and resume when visible and online",async()=>{
 await fixture(async page=>{
  await page.evaluate("window.__hidden=true;document.dispatchEvent(new Event('visibilitychange'))");await page.clock.runFor(60_000);
  assert.equal(await page.evaluate("window.__calls.length"),0);
  await page.evaluate("window.__online=false;window.__hidden=false;document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('offline'))");
  await page.clock.runFor(60_000);assert.equal(await page.evaluate("window.__calls.length"),0);
  await page.evaluate("window.__last=61;window.__online=true;window.dispatchEvent(new Event('online'))");await page.clock.runFor(1);
  await expect(log(page).getByText("Incoming reply 61",{exact:true})).toHaveCount(1);
 });
});
test("refresh failure backs off without stealing focus or erasing the draft; manual retry works",async()=>{
 await fixture(async page=>{
  await reply(page).fill("Network draft");await reply(page).focus();await page.evaluate("window.__error=true");
  await page.clock.runFor(15_000);await expect(page.getByText("Refresh unavailable. Your draft is still here.",{exact:true})).toBeVisible();
  await expect(reply(page)).toBeFocused();await expect(reply(page)).toHaveValue("Network draft");
  assert.equal(await page.evaluate("window.__calls.length"),1);await page.clock.runFor(29_000);
  assert.equal(await page.evaluate("window.__calls.length"),1);
  await page.evaluate("window.__error=false;window.__last=61");await refresh(page).click();
  await expect(log(page).getByText("Incoming reply 61",{exact:true})).toHaveCount(1);await expect(reply(page)).toHaveValue("Network draft");
 });
});
test("a pending refresh is aborted before a write and cannot overwrite its saved result",async()=>{
 await fixture(async page=>{
  await page.evaluate("window.__hold=true");await page.clock.runFor(15_000);
  await expect.poll(()=>page.evaluate("Boolean(window.__release)")).toBe(true);
  await reply(page).fill("Save this reply");await page.getByRole("button",{name:"Send message",exact:true}).click();
  await expect(reply(page)).toHaveValue("");assert.equal(await page.evaluate("window.__aborted"),1);
  await expect(log(page).getByText("Saved own reply",{exact:true})).toHaveCount(1);
  await page.evaluate("window.__release()");await expect(log(page).getByText("Saved own reply",{exact:true})).toHaveCount(1);
 });
});
test("a superseded refresh cannot replace a newer list page or change its open draft",async()=>{
 await fixture(async page=>{
  await reply(page).fill("Page draft");await page.evaluate("window.__hold=true");await page.clock.runFor(15_000);
  await expect.poll(()=>page.evaluate("Boolean(window.__release)")).toBe(true);
  await page.getByRole("button",{name:"Next page",exact:true}).click();
  await expect(page.getByRole("navigation",{name:"Inbox pages"})).toContainText("Page 2 of 2");
  await page.evaluate("window.__release()");await expect(reply(page)).toHaveValue("Page draft");
  await expect(page.getByRole("navigation",{name:"Inbox pages"})).toContainText("Page 2 of 2");
 });
});
test("a 171-message gap stays buffered until joined to existing history and retains older-page progress",async()=>{
 await fixture(async page=>{
  // Keep the continuation in flight until the partial state has been inspected.
  // A busy browser may otherwise finish both requests before the first assertion.
  await reply(page).fill("Catch-up draft");await page.evaluate("window.__last=231;window.__holdContinuation=true");await page.clock.runFor(15_000);
  await expect(page.getByText("Catching up on replies. Your draft stays in place.",{exact:true})).toBeVisible();
  await expect(log(page).getByText(/^Incoming reply \d+$/)).toHaveCount(0);
  await page.clock.runFor(250);
  await expect.poll(()=>page.evaluate("Boolean(window.__release)")).toBe(true);
  await page.evaluate("window.__release()");
  await expect(log(page).getByText(/^Incoming reply \d+$/)).toHaveCount(171);
  await expect(reply(page)).toHaveValue("Catch-up draft");
  const calls=await page.evaluate("window.__calls") as {before:{id:string}|null;after:{id:string}}[];
  assert.equal(calls.length,2);assert.ok(calls[1].before);assert.equal(calls[0].after.id,calls[1].after.id);
  await page.getByRole("button",{name:"Load older messages",exact:true}).click();
  await expect(log(page).getByText(/^History reply \d+$/)).toHaveCount(60);
 });
});
test("provider drafts remain visible if another browser archives the thread",async()=>{
 await fixture(async page=>{
  await reply(page).fill("Keep closed-thread draft");await page.getByText("More inquiry actions",{exact:true}).click();
  await page.getByRole("textbox",{name:"Optional rejection note",exact:true}).fill("Keep closed-thread note");
  await page.evaluate("window.__archived=true");await refresh(page).click();
  await expect(page.getByRole("textbox",{name:"Unsent reply draft",exact:true})).toHaveValue("Keep closed-thread draft");
  await expect(page.getByRole("textbox",{name:"Unsent rejection note",exact:true})).toHaveValue("Keep closed-thread note");
  await expect(page.getByRole("button",{name:"Send message",exact:true})).toHaveCount(0);
 },true);
});
test("expired sessions stop automatic retries and keep drafts available for manual recovery",async()=>{
 await fixture(async page=>{
  await reply(page).fill("Session draft");await page.evaluate("window.__error=true;window.__expired=true");await page.clock.runFor(15_000);
  await expect(page.getByText("Refresh unavailable. Your draft is still here.",{exact:true})).toBeVisible();await page.clock.runFor(120_000);
  assert.equal(await page.evaluate("window.__calls.length"),1);await expect(reply(page)).toHaveValue("Session draft");
  await page.evaluate("window.__error=false");await refresh(page).click();
  await expect(refresh(page)).toBeEnabled();assert.equal(await page.evaluate("window.__calls.length"),2);
 });
});
