import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type * as Actions from "../app/messages/actions";
let actions: typeof Actions;
const ids={accountId:"b8000000-0000-4000-8000-000000000001",conversationId:"b8000000-0000-4000-8100-000000000001",operationId:"b8000000-0000-4000-8200-000000000001"};
const fixture={profile:{id:ids.accountId,role:"user"} as {id:string;role:string}|null,
 calls:[] as {name:string;args:Record<string,unknown>}[],paths:[] as string[],
 error:null as {code:string;message:string;details?:string}|null,throws:false,readFails:false,badReceipt:false,notFound:false};
before(async()=>{
  actions=await loadServerModule<typeof Actions>("app/messages/actions.ts",{
    "next/cache":"export const revalidatePath=p=>fixture.paths.push(p);",
    "@/lib/auth/session":"export const getCurrentProfile=async()=>fixture.profile;",
    "@/lib/supabase/server":`export const getServerSupabaseClient=async()=>({rpc:async(name,args)=>{
      fixture.calls.push({name,args});if(fixture.throws)throw Error('PRIVATE transport');
      return {error:fixture.error,data:fixture.badReceipt?{}:fixture.notFound?null:{
        operation_id:args.target_operation_id,contact_request_id:ids.conversationId,
        kind:name==='update_contact_request_status_once'?'status':'message',
        message_id:name==='update_contact_request_status_once'?null:'b8000000-0000-4000-8300-000000000001',
        replayed:name==='get_conversation_write_receipt',status:args.target_status||'new'}};}});`,
    "@/lib/messages/inbox":`export const getInboxThread=async()=>{if(fixture.readFails)throw Error('PRIVATE read');
      return {status:'success',thread:{summary:{id:ids.conversationId,status:'new'},messages:[],hasOlder:false,nextCursor:null,pageSize:50}};};`,
    "@/lib/messages":`export const getConversationMessages=async()=>{if(fixture.readFails)throw Error('PRIVATE read');return []};
      export const getConversationPatch=async()=>({id:ids.conversationId,status:'new'});
      export const getConversationRequestIds=async()=>[ids.conversationId];`,
  },{fixture,ids});
});
function input() {
  fixture.profile={id:ids.accountId,role:"user"};fixture.calls=[];fixture.paths=[];fixture.error=null;
  fixture.throws=false;fixture.readFails=false;fixture.badReceipt=false;fixture.notFound=false;
  return {...ids,mode:"consumer" as const,body:"  Reply  "};
}
test("message writes use the user-bound keyed RPC with only original content and operation identity",async()=>{
  const result=await actions.sendConversationMessage(input());
  assert.equal(result.writeOutcome,"saved"); assert.equal(result.status,"success");
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.calls)),[{name:"send_contact_request_message_once",args:{
    message_body:"Reply",target_contact_request_id:ids.conversationId,target_operation_id:ids.operationId}}]);
  assert.deepEqual(fixture.paths,["/dashboard","/provider/dashboard"]);
});
test("switched, missing and invalid sessions never send under the form's stale identity",async()=>{
  for (const profile of [null,{id:ids.operationId,role:"user"},{id:ids.accountId,role:"admin"}]) {
    const data=input();fixture.profile=profile;
    assert.equal((await actions.sendConversationMessage(data)).status,"error"); assert.equal(fixture.calls.length,0);
  }
  const data=input(); assert.equal((await actions.sendConversationMessage({...data,operationId:"bad"})).status,"error");
  assert.equal(fixture.calls.length,0);
});
test("quota failure is definite, has safe retry guidance and does not echo database details",async()=>{
  const data=input();fixture.error={code:"PT429",message:"PRIVATE credentials",details:'{"retry_after_seconds":61}'};
  const result=await actions.sendConversationMessage(data);
  assert.equal(result.writeOutcome,"not_saved"); assert.match(result.message,/2 minutes/);
  assert.ok(!JSON.stringify(result).includes("PRIVATE"));assert.deepEqual(fixture.paths,[]);
});
test("transport and malformed success remain uncertain while a committed write survives view-refresh failure",async()=>{
  for (const mode of ["throw","receipt"]) {
    const data=input();fixture.throws=mode==="throw";fixture.badReceipt=mode==="receipt";
    assert.equal((await actions.sendConversationMessage(data)).writeOutcome,"unknown");
  }
  const data=input();fixture.readFails=true;
  const saved=await actions.sendConversationMessage(data);
  assert.equal(saved.status,"success"); assert.equal(saved.writeOutcome,"saved");assert.match(saved.message,/saved/);
});
test("provider status notes use keyed status RPC and archive ignores an unrelated note",async()=>{
  const data=input();fixture.profile={id:ids.accountId,role:"provider"};
  assert.equal((await actions.updateConversationStatus({...data,mode:"provider",status:"archived",note:"ignored"})).writeOutcome,"saved");
  assert.equal(fixture.calls[0].name,"update_contact_request_status_once");
  assert.equal(fixture.calls[0].args.target_provider_note,null);
  assert.equal(fixture.calls[0].args.target_operation_id,ids.operationId);
});
test("receipt recovery distinguishes not-found and validates account/request scope",async()=>{
  const data=input();fixture.notFound=true;
  assert.equal((await actions.recoverConversationWrite({...data,kind:"message"})).status,"not_found");
  assert.equal(fixture.calls[0].name,"get_conversation_write_receipt");
  fixture.notFound=false;
  assert.equal((await actions.recoverConversationWrite({...data,kind:"message"})).status,"success");
  assert.equal((await actions.recoverConversationWrite({...data,conversationId:ids.operationId,kind:"message"})).status,"error");
});

test("read-marker throttling does not block loading saved messages",async()=>{
  const data=input();fixture.error={code:"PT429",message:"abuse_quota_exceeded",details:'{"retry_after_seconds":60}'};
  const result=await actions.openConversation(data);
  assert.equal(result.status,"success");assert.match(result.readWarning??"",/read status/);assert.ok(result.messages);
});
