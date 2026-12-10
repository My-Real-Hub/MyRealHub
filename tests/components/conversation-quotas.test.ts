import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, expect, type Browser, type Page } from "@playwright/test";

// Offline component fixtures: blocked network, no website or real account.
const root=fileURLToPath(new URL("../../",import.meta.url));
let browser:Browser|undefined,bundle="";
const source=`
import React from 'react';import {createRoot} from 'react-dom/client';
import {ConversationCenter} from '@/components/messages/conversation-center';
const request='b9000000-0000-4000-8100-000000000001';
const account='b9000000-0000-4000-8000-000000000001';
const conversation={id:request,providerProfileId:'b9000000-0000-4000-8110-000000000001',requestCount:1,requestIds:[request],
 subject:'Fixture inquiry',status:'new',deliveryMethod:'in_app',emailDeliveryStatus:'not_requested',emailDeliveryError:null,
 createdAt:'2026-12-08T15:00:00Z',updatedAt:'2026-12-08T15:00:00Z',lastMessageAt:'2026-12-08T15:00:00Z',
 providerLastReadAt:null,senderLastReadAt:null,preview:'Initial inquiry',unread:false,lastSenderUserId:account,
 participant:{name:'Fixture provider',subtitle:null,avatarUrl:null,href:null},senderContact:null};
window.__thread=()=>({summary:{...conversation,threadKey:window.__mode==='provider'?'p:'+'a'.repeat(64):'c:'+request},messages:[],pageSize:50,hasOlder:false,nextCursor:null});
window.__saved=()=>({status:'success',writeOutcome:'saved',message:'Message saved.',thread:window.__thread()});
window.__open=async()=>({status:'success',thread:window.__thread()});
window.__write=async(kind,input)=>{window.__calls.push({kind,input});if(window.__hold)await new Promise(resolve=>window.__release=resolve);return window.__result||window.__saved();};
window.__recover=async input=>{window.__recoveries.push(input);return window.__recovery||{status:'not_found'}};
let instance;window.__mount=()=>{instance?.unmount();instance=createRoot(document.getElementById('root'));
 instance.render(<ConversationCenter data={{mode:window.__mode||'consumer',viewer:{id:account,name:'Fixture viewer',email:null,avatarUrl:null},
 inbox:{mode:window.__mode||'consumer',items:[window.__thread().summary],page:1,pageSize:25,totalCount:1,totalConversations:1,unreadCount:0},selectedThread:window.__thread(),total:1,unreadCount:0,errorMessage:null}}/>)};
window.__calls=[];window.__recoveries=[];window.__sequence=0;const storage=new Map();
Object.defineProperty(window,'sessionStorage',{value:{getItem:key=>{if(window.__storageBlocked)throw Error('blocked');return storage.get(key)||null;},
 setItem:(key,value)=>{if(window.__storageBlocked)throw Error('blocked');storage.set(key,value);}},configurable:true});
Object.defineProperty(window.crypto,'randomUUID',{value:()=> 'b9000000-0000-4000-8200-'+String(++window.__sequence).padStart(12,'0'),configurable:true});
Object.defineProperty(window.crypto,'subtle',{value:{digest:async(_,bytes)=>{const out=new Uint8Array(32);bytes.forEach((b,i)=>out[i%32]=(out[i%32]+b)%256);return out.buffer}},configurable:true});
`;
before(async()=>{
  const result=await build({stdin:{contents:source,loader:"tsx",resolveDir:root},bundle:true,write:false,format:"iife",platform:"browser",
    jsx:"automatic",tsconfig:root+"tsconfig.json",define:{"process.env.NODE_ENV":'"development"'},
    plugins:[{name:"offline-conversation",setup(builder){
      builder.onResolve({filter:/^@\/app\/messages\/actions$/},()=>({path:"actions",namespace:"fixture"}));
      builder.onResolve({filter:/^@\/app\/messages\/inbox-actions$/},()=>({path:"inbox",namespace:"fixture"}));
      builder.onResolve({filter:/^next\/link$/},()=>({path:"link",namespace:"fixture"}));
      builder.onLoad({filter:/.*/,namespace:"fixture"},args=>({loader:"js",resolveDir:root,contents:args.path==="inbox"
        ? "export const openInboxThread=(...args)=>window.__open(...args);export const loadInboxThread=(...args)=>window.__open(...args);export const loadInboxPage=async()=>({status:'success',page:{mode:window.__mode||'consumer',items:[window.__thread().summary],page:1,pageSize:25,totalCount:1,totalConversations:1,unreadCount:0}});"
        : args.path==="actions"
        ? "export const openConversation=(...args)=>window.__open(...args);export const sendConversationMessage=input=>window.__write('message',input);export const updateConversationStatus=input=>window.__write('status',input);export const recoverConversationWrite=input=>window.__recover(input);"
        : "import React from 'react';export default props=>React.createElement('a',props,props.children);"}));
    }}]});
  bundle=result.outputFiles[0].text;browser=await chromium.launch({headless:true});
});
after(async()=>{await browser?.close();});
async function fixture(run:(page:Page)=>Promise<void>,provider=false){
  assert.ok(browser);const page=await browser.newPage();page.setDefaultTimeout(5000);
  const requests:string[]=[];page.on("request",request=>requests.push(request.url()));await page.route("**/*",route=>route.abort());
  try{
    await page.setContent("<!doctype html><html><body><div id='root'></div></body></html>");
    await page.addScriptTag({content:bundle});if(provider)await page.evaluate("window.__mode='provider'");
    await page.evaluate("window.__mount()");await expect(page.getByRole("button",{name:"Send message",exact:true})).toBeVisible();
    await run(page);assert.equal(page.url(),"about:blank");assert.deepEqual(requests,[]);
  }finally{await page.close();}
}
const reply=(page:Page)=>page.getByRole("textbox",{name:"Reply",exact:true});
const send=(page:Page)=>page.getByRole("button",{name:"Send message",exact:true});
test("unknown send preserves draft and operation key; retry saves once",async()=>{
  await fixture(async page=>{
    await page.evaluate("window.__result={status:'error',writeOutcome:'unknown',message:'Retry this same message.'}");
    await reply(page).fill("Original reply");await send(page).click();
    await expect(page.getByRole("alert")).toBeFocused();await expect(reply(page)).toHaveValue("Original reply");
    await page.evaluate("window.__result=window.__saved()");await send(page).click();await expect(reply(page)).toHaveValue("");
    const keys=await page.evaluate("window.__calls.map(call=>call.input.operationId)") as string[];
    assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);
  });
});
test("rate-limited draft can be edited while a confirmed denial starts no saved intent",async()=>{
  await fixture(async page=>{
    await page.evaluate("window.__result={status:'error',writeOutcome:'not_saved',message:'Try again in 2 minutes.'}");
    await reply(page).fill("First draft");await send(page).click();
    await expect(page.getByRole("alert")).toHaveText("Try again in 2 minutes.");await expect(reply(page)).toHaveValue("First draft");
    await reply(page).fill("Edited draft");await page.evaluate("window.__result=window.__saved()");await send(page).click();
    const keys=await page.evaluate("window.__calls.map(call=>call.input.operationId)") as string[];
    assert.notEqual(keys[0],keys[1]);await expect(reply(page)).toHaveValue("");
  });
});
test("remount restores the pending identity without persisting message text",async()=>{
  await fixture(async page=>{
    await page.evaluate("window.__result={status:'error',writeOutcome:'unknown',message:'Unconfirmed'}");
    await reply(page).fill("Re-entered after refresh");await send(page).click();await expect(page.getByRole("alert")).toBeVisible();
    await page.evaluate("window.__mount();window.__result=window.__saved()");
    await reply(page).fill("Re-entered after refresh");await send(page).click();await expect(reply(page)).toHaveValue("");
    const keys=await page.evaluate("window.__calls.map(call=>call.input.operationId)") as string[];
    assert.equal(keys[0],keys[1]);
  });
});
test("pending send disables repeat actions and preserves the read-only draft",async()=>{
  await fixture(async page=>{
    await page.evaluate("window.__hold=true");await reply(page).fill("Pending reply");await send(page).click();
    await expect(page.getByRole("button",{name:"Sending...",exact:true})).toBeDisabled();await expect(reply(page)).toHaveAttribute("readonly","");
    await page.evaluate("document.querySelector('textarea').closest('form').requestSubmit()");
    assert.equal(await page.evaluate("window.__calls.length"),1);
    await page.evaluate("window.__release()");await expect(send(page)).toBeEnabled();await expect(reply(page)).toHaveValue("");
  });
});
test("changed uncertain draft checks the prior receipt before allowing a new send",async()=>{
  await fixture(async page=>{
    await page.evaluate("window.__result={status:'error',writeOutcome:'unknown',message:'Unconfirmed'}");
    await reply(page).fill("Original reply");await send(page).click();await expect(page.getByRole("alert")).toBeVisible();
    await reply(page).fill("New edited reply");
    await page.evaluate("window.__recovery=window.__saved();window.__result=window.__saved()");
    await send(page).click();await expect(page.getByRole("status")).toContainText("Your earlier action was saved");
    assert.equal(await page.evaluate("window.__calls.length"),1);assert.equal(await page.evaluate("window.__recoveries.length"),1);
    await expect(reply(page)).toHaveValue("New edited reply");await send(page).click();await expect(reply(page)).toHaveValue("");
    const keys=await page.evaluate("window.__calls.map(call=>call.input.operationId)") as string[];assert.notEqual(keys[0],keys[1]);
  });
});
test("blocked intent storage prevents a request and keeps the draft",async()=>{
  await fixture(async page=>{
    await page.evaluate("window.__storageBlocked=true");await reply(page).fill("Keep this draft");await send(page).click();
    await expect(page.getByRole("alert")).toBeFocused();assert.equal(await page.evaluate("window.__calls.length"),0);
    await expect(reply(page)).toHaveValue("Keep this draft");
  });
});
test("provider rejection-note retry keeps its operation ID and note",async()=>{
  await fixture(async page=>{
    await page.getByText("More inquiry actions",{exact:true}).click();
    const note=page.getByRole("textbox",{name:"Optional rejection note",exact:true});
    const reject=page.getByRole("button",{name:"Reject inquiry",exact:true});
    await page.evaluate("window.__result={status:'error',writeOutcome:'unknown',message:'Retry this update.'}");
    await note.fill("Provider note");await reject.click();await expect(page.getByRole("alert")).toBeVisible();await expect(note).toHaveValue("Provider note");
    await page.evaluate("window.__result=window.__saved()");await reject.click();await expect(note).toHaveValue("");
    const keys=await page.evaluate("window.__calls.map(call=>call.input.operationId)") as string[];assert.equal(keys[0],keys[1]);
  },true);
});
