import assert from "node:assert/strict";
import { test } from "node:test";
import { conversationIntentStore, conversationWriteFingerprint, ConversationIntentError, parseConversationWriteReceipt } from "../lib/messages/write-intent";

const scope = { accountId:"b7000000-0000-4000-8000-000000000001", conversationId:"b7000000-0000-4000-8100-000000000001", kind:"message" as const };
const id = (n:number) => "b7000000-0000-4000-8200-" + String(n).padStart(12,"0");
function fixture() {
  const entries = new Map<string,string>(); let sequence = 0;
  const storage = { getItem:(key:string)=>entries.get(key)??null, setItem:(key:string,value:string)=>{entries.set(key,value);} };
  return { entries, storage, store:conversationIntentStore(storage,()=>id(++sequence)) };
}
test("unconfirmed message identity survives a new store instance without storing text", () => {
  const f=fixture(); const first=f.store.begin(scope,"a".repeat(64));
  const restored=conversationIntentStore(f.storage,()=>id(99)).begin(scope,"a".repeat(64));
  assert.equal(restored.intent.operationId,first.intent.operationId); assert.equal(restored.matches,true);
  assert.ok(!JSON.stringify([...f.entries.values()]).includes("message text"));
  assert.deepEqual(Object.keys(JSON.parse([...f.entries.values()][0])).sort(),["fingerprint","operationId","status","version"]);
});
test("changed unconfirmed content never silently rotates the operation key", () => {
  const f=fixture(); const first=f.store.begin(scope,"a".repeat(64));
  const changed=f.store.begin(scope,"b".repeat(64));
  assert.equal(changed.matches,false); assert.equal(changed.intent.operationId,first.intent.operationId);
});
test("only saved or definitively rejected work can start a fresh intent", () => {
  for (const state of ["saved","rejected"] as const) {
    const f=fixture(); const first=f.store.begin(scope,"a".repeat(64));
    f.store.finish(scope,first.intent.operationId,state);
    const next=f.store.begin(scope,"b".repeat(64)); assert.equal(next.matches,true); assert.notEqual(next.intent.operationId,first.intent.operationId);
  }
});
test("account, conversation and operation kind isolate tab-storage namespaces", () => {
  const f=fixture(); const first=f.store.begin(scope,"a".repeat(64)).intent;
  for (const changed of [{...scope,accountId:id(5)},{...scope,conversationId:id(6)},{...scope,kind:"status" as const}]) {
    assert.notEqual(f.store.begin(changed,"a".repeat(64)).intent.operationId,first.operationId);
  }
  assert.throws(()=>f.store.finish(scope,id(99),"saved"),ConversationIntentError);
});
test("blocked, corrupt and unverifiable storage fails closed", () => {
  for (const raw of ["bad","{}",'{"version":1,"status":"pending","operationId":"bad","fingerprint":"x"}']) {
    const store=conversationIntentStore({getItem:()=>raw,setItem:()=>{}},()=>id(1));
    assert.throws(()=>store.begin(scope,"a".repeat(64)),ConversationIntentError);
  }
  const store=conversationIntentStore({getItem:()=>null,setItem:()=>{throw Error("blocked");}},()=>id(1));
  assert.throws(()=>store.begin(scope,"a".repeat(64)),ConversationIntentError);
  const f=fixture(); const first=f.store.begin(scope,"a".repeat(64)); f.store.finish(scope,first.intent.operationId,"saved");
  assert.throws(()=>f.store.finish(scope,first.intent.operationId,"rejected"),ConversationIntentError);
});
test("fingerprint binds normalized content to request, kind and status", async () => {
  const base={kind:"message" as const,conversationId:scope.conversationId,text:"Hello"};
  const original=await conversationWriteFingerprint(base);
  assert.equal(original,await conversationWriteFingerprint({...base,text:"  Hello  "}));
  for (const changed of [{...base,text:"Different"},{...base,conversationId:id(3)},{...base,kind:"status" as const,status:"rejected"}]) {
    assert.notEqual(original,await conversationWriteFingerprint(changed));
  }
});
test("write receipt validation strips additional fields and rejects mismatched shapes", () => {
  const row={operation_id:id(1),contact_request_id:scope.conversationId,kind:"message",message_id:id(2),replayed:false,status:"new",recipient:"PRIVATE"};
  const parsed=parseConversationWriteReceipt(row);
  assert.ok(parsed); assert.ok(!JSON.stringify(parsed).includes("PRIVATE"));
  for (const change of [{operation_id:"bad"},{message_id:null},{kind:"other"},{replayed:"false"},{status:"other"}]) {
    assert.equal(parseConversationWriteReceipt({...row,...change}),null);
  }
});
