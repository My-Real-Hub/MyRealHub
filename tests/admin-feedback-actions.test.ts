import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type * as Actions from "../app/admin/dashboard/actions";
const id="b9820000-0000-4000-8000-000000000001",version="2026-12-09T13:00:00.123456+00:00";
const f={allowed:true,error:null as {code:string;message:string}|null,calls:[] as {name:string;args:unknown}[],paths:[] as string[]};
let actions:typeof Actions;
before(async()=>{actions=await loadServerModule<typeof Actions>("app/admin/dashboard/actions.ts",{
 "next/cache":"export const revalidatePath=path=>f.paths.push(path)",
 "next/navigation":"export function redirect(path){throw Error('REDIRECT:'+path)}",
 "@/lib/auth/session":"export async function requireProfileRole(role){if(role!=='admin'||!f.allowed)throw Error('FORBIDDEN')}",
 "@/lib/providers/listing-save":"export const getListingRevision=()=>1;export const runListingOperation=()=>{}",
 "@/lib/supabase/server":"export async function getServerSupabaseClient(){return {rpc:async(name,args)=>{f.calls.push({name,args});return {error:f.error}}}}",
 },{f,FormData});});
function reset(){f.allowed=true;f.error=null;f.calls=[];f.paths=[];}
function form(overrides:Record<string,string>={}){
 const values={feedbackId:id,status:"reviewing",internalNotes:" PRIVATE TRIAGE ",userReply:" Thanks for reporting this. ",
  expectedUpdatedAt:version,returnFeedbackStatus:"all",returnFeedbackType:"all",...overrides};
 const data=new FormData();for(const [key,value] of Object.entries(values))data.set(key,value);return data;
}
test("admin saves reply, notes and status together with the full precision version then refreshes both views",async()=>{
 reset();await assert.rejects(actions.updateFeedbackSubmission(form()),/feedbackAction=updated/);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].name,"update_platform_feedback_with_reply");
 assert.deepEqual(JSON.parse(JSON.stringify(f.calls[0].args)),{target_feedback_id:id,target_status:"reviewing",
  target_internal_notes:"PRIVATE TRIAGE",target_user_reply:"Thanks for reporting this.",target_expected_updated_at:version});
 assert.deepEqual(f.paths,["/admin/dashboard","/feedback/history","/feedback/history/"+id]);
});
test("clearing the reply is explicit and never copies internal notes into it",async()=>{
 reset();await assert.rejects(actions.updateFeedbackSubmission(form({userReply:"  "})),/feedbackAction=updated/);
 const args=f.calls[0].args as Record<string,unknown>;assert.equal(args.target_user_reply,null);
 assert.equal(args.target_internal_notes,"PRIVATE TRIAGE");
});
test("non-administrators are denied before touching the database",async()=>{
 reset();f.allowed=false;await assert.rejects(actions.updateFeedbackSubmission(form()),/FORBIDDEN/);
 assert.equal(f.calls.length,0);assert.equal(f.paths.length,0);
});
test("oversized fields and missing or malformed versions do not reach the database",async()=>{
 const cases:Record<string,string>[]=[{userReply:"x".repeat(3001)},{internalNotes:"x".repeat(3001)},
  {expectedUpdatedAt:""},{expectedUpdatedAt:"bad"}];
 for(const values of cases){
  reset();await assert.rejects(actions.updateFeedbackSubmission(form(values)),/feedbackAction=invalid/);
  assert.equal(f.calls.length,0);
 }
});
test("stale saves show a conflict and never report success or revalidate a failed write",async()=>{
 reset();f.error={code:"PT409",message:"PRIVATE DATABASE MESSAGE"};
 await assert.rejects(actions.updateFeedbackSubmission(form()),error=>
  String(error).includes("feedbackAction=conflict")&&!String(error).includes("PRIVATE"));
 assert.equal(f.paths.length,0);
 reset();f.error={code:"42501",message:"PRIVATE DATABASE MESSAGE"};
 await assert.rejects(actions.updateFeedbackSubmission(form()),/feedbackAction=error/);assert.equal(f.paths.length,0);
});
