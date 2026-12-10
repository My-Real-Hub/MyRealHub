import assert from "node:assert/strict";
import { before, test } from "node:test";
import { parseInboxQuery, parseInboxThreadQuery } from "../lib/messages/inbox-query";
import { loadServerModule } from "./helpers/server-module";
import type * as Inbox from "../lib/messages/inbox";
import type * as Actions from "../app/messages/inbox-actions";
const id="e1810000-0000-4000-8000-000000000001",provider="e1810000-0000-4000-8100-000000000001";
const at="2026-12-10T12:00:00.123456+00:00";
const item={id,providerProfileId:provider,threadKey:"c:"+id,requestCount:1,subject:"My inquiry",status:"new",
 deliveryMethod:"in_app",emailDeliveryStatus:"not_requested",emailDeliveryError:null,
 createdAt:at,updatedAt:at,lastMessageAt:at,providerLastReadAt:null,senderLastReadAt:null,
 preview:"Latest reply",unread:false,lastSenderUserId:null,
 participant:{name:"Public Provider",subtitle:null,avatarUrl:null,href:"/providers/public-provider"},
 senderContact:null};
const f={page:null as unknown,thread:null as unknown,profile:{role:"user"} as {role:string}|null,
 error:false,throwing:false,markData:true,markError:null as unknown,calls:[] as {name:string;args:Record<string,unknown>}[]};
let inbox:typeof Inbox,actions:typeof Actions;
before(async()=>{
 const mocks={
  "next/cache":"export const revalidatePath=()=>{};",
  "@/lib/auth/session":"export async function getCurrentProfile(){return f.profile}",
  "@/lib/supabase/server":String.raw`export async function getServerSupabaseClient(){return {rpc:async(name,args)=>{
   f.calls.push({name,args});if(f.throwing)throw Error('PRIVATE TRANSPORT');
   return {error:name==='mark_my_inbox_thread_read'?f.markError:f.error?{code:'PRIVATE',message:'PRIVATE TOKEN'}:null,data:name==='mark_my_inbox_thread_read'?f.markData:name==='get_my_inbox_page'?f.page:f.thread}}}}`,
 };
 inbox=await loadServerModule<typeof Inbox>("lib/messages/inbox.ts",mocks,{f});
 actions=await loadServerModule<typeof Actions>("app/messages/inbox-actions.ts",mocks,{f});
});
function reset(){
 f.error=false;f.throwing=false;f.markData=true;f.markError=null;f.calls=[];f.profile={role:"user"};
 f.page={mode:"consumer",page:1,pageSize:25,totalCount:1,totalConversations:1,unreadCount:0,
  items:[{...item,internal_notes:"PRIVATE",participant:{...item.participant,notification_email:"PRIVATE"}}],private_recipient:"PRIVATE"};
 f.thread={summary:{...item,private_recipient:"PRIVATE"},pageSize:50,hasOlder:false,nextCursor:null,
  messages:[{id,contactRequestId:id,senderUserId:null,senderName:"Sender",senderEmail:null,senderAvatarUrl:null,
   body:"Message text",createdAt:at,isOwn:false,private_diagnostics:"PRIVATE"}]};
}
test("inbox query defaults are bounded and mode cannot select another account",()=>{
 assert.deepEqual(parseInboxQuery({mode:"consumer"}),{mode:"consumer",page:1,query:"",unreadOnly:false});
 assert.deepEqual(parseInboxQuery({mode:"provider",page:4,query:" needle ",unreadOnly:true}),
  {mode:"provider",page:4,query:"needle",unreadOnly:true});
 for(const bad of [null,{}, {mode:"admin"},{mode:"consumer",page:0},{mode:"consumer",page:1.5},
  {mode:"consumer",page:1000001},{mode:"consumer",query:"x".repeat(201)},
  {mode:"consumer",query:"bad\nquery"},{mode:"consumer",unreadOnly:"true"}])assert.equal(parseInboxQuery(bad),null);
});
test("message cursor requires a complete valid pair and retains full timestamp precision",()=>{
 assert.deepEqual(parseInboxThreadQuery({mode:"consumer",conversationId:id,before:{id,createdAt:at}}),
  {mode:"consumer",conversationId:id,before:{id,createdAt:at}});
 for(const before of [{id},{createdAt:at},{id:"bad",createdAt:at},{id,createdAt:"bad"}])
  assert.equal(parseInboxThreadQuery({mode:"consumer",conversationId:id,before}),null);
});
test("page loader uses only authenticated RPC query parameters and drops unexpected private fields",async()=>{
 reset();const result=await inbox.getInboxPage({mode:"consumer",page:1,query:" needle "});
 assert.equal(result.status,"success");assert.equal(f.calls[0].name,"get_my_inbox_page");
 assert.deepEqual(JSON.parse(JSON.stringify(f.calls[0].args)),{target_mode:"consumer",target_page:1,target_query:"needle",target_unread_only:false});
 assert.ok(!JSON.stringify(result).includes("PRIVATE"));
});
test("malformed pages, duplicate threads and incomplete counts fail closed",async()=>{
 const cases=[{pageSize:1000},{page:2},{totalCount:2},{unreadCount:2},{items:[{...item,status:["new"]}]},
  {items:[item,item],totalCount:2,totalConversations:2}];
 for(const bad of cases){reset();f.page={...f.page as object,...bad};assert.equal((await inbox.getInboxPage({mode:"consumer"})).status,"error")}
});
test("provider sender contact is explicit and cannot leak into the customer projection",async()=>{
 reset();const p={...item,threadKey:"p:"+"a".repeat(64),senderContact:{email:"sender@example.invalid",phone:null}};
 f.page={...f.page as object,mode:"provider",items:[p]};
 const result=await inbox.getInboxPage({mode:"provider"});assert.equal(result.status,"success");
 if(result.status==="success")assert.equal(result.page.items[0].senderContact?.email,"sender@example.invalid");
 f.page={...f.page as object,mode:"consumer"};assert.equal((await inbox.getInboxPage({mode:"consumer"})).status,"error");
});
test("old-thread loader exposes whitelisted messages while missing and unrelated IDs return not-found",async()=>{
 reset();let result=await inbox.getInboxThread({mode:"consumer",conversationId:id});assert.equal(result.status,"success");
 assert.ok(!JSON.stringify(result).includes("PRIVATE"));
 assert.equal(f.calls[0].name,"get_my_inbox_thread");
 f.thread=null;result=await inbox.getInboxThread({mode:"consumer",conversationId:id});assert.equal(result.status,"not_found");
});
test("older-page cursor is passed without millisecond rounding and matches the oldest returned message",async()=>{
 reset();const messages=Array.from({length:50},(_,n)=>({id:"e1810000-0000-4000-8200-"+String(n+1).padStart(12,"0"),
  contactRequestId:id,senderUserId:null,senderName:"Sender",senderEmail:null,senderAvatarUrl:null,
  body:"Older message "+n,createdAt:at,isOwn:false}));
 f.thread={summary:item,pageSize:50,hasOlder:true,nextCursor:{id:messages[0].id,createdAt:at},messages};
 let result=await inbox.getInboxThread({mode:"consumer",conversationId:id,before:{id,createdAt:at}});
 assert.equal(result.status,"success");assert.equal(f.calls[0].args.target_before_created_at,at);
 f.thread={...f.thread as object,nextCursor:{id,createdAt:at}};
 result=await inbox.getInboxThread({mode:"consumer",conversationId:id});assert.equal(result.status,"error");
});
test("invalid inputs do not issue RPCs and database failures never expose diagnostics",async()=>{
 reset();assert.equal((await inbox.getInboxPage({mode:"admin"})).status,"error");assert.equal(f.calls.length,0);
 assert.equal((await inbox.getInboxThread({mode:"consumer",conversationId:"../private"})).status,"error");assert.equal(f.calls.length,0);
 for(const kind of ["error","throw"]){reset();f.error=kind==="error";f.throwing=kind==="throw";
  const result=await inbox.getInboxPage({mode:"consumer"});assert.equal(result.status,"error");
  assert.ok(!JSON.stringify(result).includes("PRIVATE"));
 }
});
test("server read actions enforce role/mode before using the query layer",async()=>{
 for(const profile of [null,{role:"admin"}]){reset();f.profile=profile;
  assert.equal((await actions.loadInboxPage({mode:"consumer"})).status,"error");assert.equal(f.calls.length,0)}
 reset();assert.equal((await actions.loadInboxPage({mode:"provider"})).status,"error");assert.equal(f.calls.length,0);
 reset();assert.equal((await actions.loadInboxThread({mode:"provider",conversationId:id})).status,"error");assert.equal(f.calls.length,0);
 reset();assert.equal((await actions.loadInboxPage({mode:"consumer"})).status,"success");
});


test("opening an unread snapshot marks only its derived thread and exact visible activity time", async()=>{
 reset();(f.thread as {summary:typeof item}).summary.unread=true;
 const result=await actions.openInboxThread({mode:"consumer",conversationId:id});
 assert.equal(result.status,"success");
 if(result.status==="success")assert.equal(result.thread.summary.unread,false);
 assert.deepEqual(f.calls.map(c=>c.name),["get_my_inbox_thread","mark_my_inbox_thread_read"]);
 assert.deepEqual(JSON.parse(JSON.stringify(f.calls[1].args)),{target_mode:"consumer",target_conversation_id:id,target_seen_at:at});
});
test("opening read history and loading older messages remain free of read-marker mutations", async()=>{
 reset();await actions.openInboxThread({mode:"consumer",conversationId:id});
 assert.deepEqual(f.calls.map(c=>c.name),["get_my_inbox_thread"]);
 f.calls=[];await actions.loadInboxThread({mode:"consumer",conversationId:id,before:{id,createdAt:at}});
 assert.deepEqual(f.calls.map(c=>c.name),["get_my_inbox_thread"]);
 f.calls=[];assert.equal((await actions.openInboxThread({mode:"consumer",conversationId:id,before:{id,createdAt:at}})).status,"error");
 assert.equal(f.calls.length,0);
});
test("read-marker quota failures preserve available messages and offer safe retry guidance", async()=>{
 reset();(f.thread as {summary:typeof item}).summary.unread=true;
 f.markError={code:"PT429",message:"PRIVATE TOKEN",details:'{"retry_after_seconds":61}'};
 const result=await actions.openInboxThread({mode:"consumer",conversationId:id});
 assert.equal(result.status,"success");
 assert.ok("readWarning" in result);if("readWarning" in result)assert.match(result.readWarning??"",/2 minutes/);
 assert.ok(!JSON.stringify(result).includes("PRIVATE"));
});
test("read-marker false or transport failures keep the unread snapshot and its history", async()=>{
 reset();(f.thread as {summary:typeof item}).summary.unread=true;f.markData=false;
 const result=await actions.openInboxThread({mode:"consumer",conversationId:id});
 assert.equal(result.status,"success");if(result.status==="success")assert.equal(result.thread.summary.unread,true);
 assert.ok("readWarning" in result);
});
