import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type * as Actions from "../app/feedback/actions";
const account="b9100000-0000-4000-8000-000000000001",operation="b9100000-0000-4000-8100-000000000001";
const f={profile:{id:account} as {id:string}|null,calls:[] as {name:string;args:Record<string,unknown>}[],
 error:null as unknown,throws:false,bad:false,refreshFails:false,missing:false,replayed:false};
let actions:typeof Actions;
before(async()=>{actions=await loadServerModule<typeof Actions>("app/feedback/actions.ts",{
 "next/cache":"export const revalidatePath=()=>{if(f.refreshFails)throw Error('PRIVATE refresh')};",
 "@/lib/auth/session":"export const getCurrentProfile=async()=>f.profile;",
 "@/lib/supabase/server":String.raw`export const getServerSupabaseClient=async()=>({rpc:async(name,args)=>{
 f.calls.push({name,args});if(f.throws)throw Error('PRIVATE');return {error:f.error,data:f.missing?null:f.bad?{}:{
 operation_id:args.target_operation_id,id:'b9100000-0000-4000-8200-000000000001',replayed:f.replayed||name==='get_feedback_submission_receipt'}};}});`,
 },{f});});
const previous={status:"idle" as const,message:"",fieldErrors:{}};
function form(){
 f.profile={id:account};f.calls=[];f.error=null;f.throws=false;f.bad=false;f.refreshFails=false;f.missing=false;f.replayed=false;
 const data=new FormData();Object.entries({accountId:account,operationId:operation,type:"bug",title:" Report ",description:" Description ",currentPageUrl:"https://myrealhub.ca/feedback",screenshotPath:""}).forEach(([k,v])=>data.set(k,v));return data;
}
test("optional page URLs save as null and MyRealHub aliases normalize before the RPC",async()=>{
 for(const value of ["","   "]){
  const data=form();data.set("currentPageUrl",value);
  assert.equal((await actions.submitPlatformFeedback(previous,data)).writeOutcome,"saved");
  assert.equal(f.calls[0].args.target_current_page_url,null);
 }
 const data=form();data.set("currentPageUrl"," HTTPS://WWW.MYREALHUB.CA/search?q=home#results ");
 assert.equal((await actions.submitPlatformFeedback(previous,data)).writeOutcome,"saved");
 assert.equal(f.calls[0].args.target_current_page_url,"https://myrealhub.ca/search?q=home#results");
});
test("external and disguised page URLs are rejected before a database call",async()=>{
 for(const value of ["https://outside.test","https://myrealhub.ca.outside.test","https://myrealhub.ca@outside.test",
  "https://user@myrealhub.ca","http://myrealhub.ca","/search","https://myrealhub.ca:443/search","https://myrealhub.ca/search\n"]){
  const data=form();data.set("currentPageUrl",value);
  const result=await actions.submitPlatformFeedback(previous,data);
  assert.equal(result.writeOutcome,"not_saved");assert.match(result.fieldErrors.currentPageUrl??"",/MyRealHub URL/);
  assert.equal(f.calls.length,0,value);
 }
});
test("feedback uses an account-bound stable submission ID and trims only validated fields",async()=>{
 const result=await actions.submitPlatformFeedback(previous,form());assert.equal(result.writeOutcome,"saved");
 assert.equal(f.calls[0].name,"submit_platform_feedback_once");assert.equal(f.calls[0].args.target_operation_id,operation);assert.equal(f.calls[0].args.target_title,"Report");
});
test("a replay is acknowledged as already sent and includes its original feedback link ID",async()=>{
 const data=form();f.replayed=true;const result=await actions.submitPlatformFeedback(previous,data);
 assert.equal(result.writeOutcome,"saved");assert.match(result.message,/already sent/);
 assert.equal(result.feedbackId,"b9100000-0000-4000-8200-000000000001");
});
test("missing or switched identity and invalid input do not issue writes",async()=>{
 let data=form();f.profile=null;assert.equal((await actions.submitPlatformFeedback(previous,data)).writeOutcome,"not_saved");assert.equal(f.calls.length,0);
 data=form();data.set("accountId",operation);assert.equal((await actions.submitPlatformFeedback(previous,data)).status,"error");assert.equal(f.calls.length,0);
 data=form();data.set("title","");assert.equal((await actions.submitPlatformFeedback(previous,data)).fieldErrors.title,"Title is required.");assert.equal(f.calls.length,0);
});
test("throttling keeps safe retry guidance while uncertain results retain their original identity",async()=>{
 let data=form();f.error={code:"PT429",message:"PRIVATE",details:'{"retry_after_seconds":600}'};
 let result=await actions.submitPlatformFeedback(previous,data);assert.equal(result.writeOutcome,"not_saved");assert.match(result.message,/10 minutes/);
 for(const mode of ["throws","bad"] as const){data=form();f[mode]=true;result=await actions.submitPlatformFeedback(previous,data);
 assert.equal(result.writeOutcome,"unknown");assert.ok(!result.message.includes("PRIVATE"));}
 data=form();f.refreshFails=true;assert.equal((await actions.submitPlatformFeedback(previous,data)).writeOutcome,"saved");
});
test("feedback recovery distinguishes saved receipts, not-found and uncertain results",async()=>{
 form();assert.equal(await actions.recoverPlatformFeedback(account,operation),"saved");
 f.missing=true;assert.equal(await actions.recoverPlatformFeedback(account,operation),"not_found");
 f.missing=false;f.bad=true;assert.equal(await actions.recoverPlatformFeedback(account,operation),"unknown");
 assert.equal(await actions.recoverPlatformFeedback(operation,operation),"unknown");
});

