import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type * as History from "../lib/feedback/history";
const viewer="b9800000-0000-4000-8000-000000000001",id="b9800000-0000-4000-8100-000000000001";
const row={id,type:"bug",title:"My report",status:"new",created_at:"2026-12-09T12:00:00Z",updated_at:"2026-12-09T12:00:00Z",
 has_reply:false,user_reply_updated_at:null};
const f={list:{} as unknown,entry:null as unknown,error:false,throwing:false,signError:false,
 signedUrl:"https://storage.example.invalid/private?token=fixture",calls:[] as {name:string;args:unknown}[],
 signed:[] as {bucket:string;path:string;seconds:number}[]};
let history:typeof History;
before(async()=>{history=await loadServerModule<typeof History>("lib/feedback/history.ts",{
 "@/lib/supabase/server":String.raw`export const getServerSupabaseClient=async()=>({
 rpc:async(name,args)=>{f.calls.push({name,args});if(f.throwing)throw Error('PRIVATE');return {error:f.error?{message:'PRIVATE'}:null,
 data:name==='get_my_platform_feedback'?f.list:f.entry};},
 storage:{from:bucket=>({createSignedUrl:async(path,seconds)=>{f.signed.push({bucket,path,seconds});return {
 error:f.signError?{}:null,data:{signedUrl:f.signedUrl}};}})}});`,
 },{f,process:{env:{NODE_ENV:"production"}}});});
function reset(){
 f.list={items:[{...row,preview:"Report preview",internal_notes:"PRIVATE"}],page:1,page_size:20,total_count:1};
 f.entry={...row,user_reply:null,description:"My description",current_page_url:"https://myrealhub.ca/search",
  screenshot_path:viewer+"/_r7/fixture.png",internal_notes:"PRIVATE",reviewed_by:"PRIVATE"};
 f.error=false;f.throwing=false;f.signError=false;f.signedUrl="https://storage.example.invalid/private?token=fixture";f.calls=[];f.signed=[];
}
test("history pagination parses only bounded whole page numbers",()=>{
 for(const value of [undefined,"","0","-1","2.5","1000001","bad"])assert.equal(history.parseFeedbackHistoryPage(value),1);
 assert.equal(history.parseFeedbackHistoryPage(["2","3"]),2);assert.equal(history.parseFeedbackHistoryPage("1000000"),1000000);
});
test("history uses the owner RPC and strips unexpected private fields from list results",async()=>{
 reset();const result=await history.getMyFeedbackHistory(1);assert.equal(result.status,"success");
 assert.equal(f.calls[0].name,"get_my_platform_feedback");assert.deepEqual(JSON.parse(JSON.stringify(f.calls[0].args)),{target_page:1});
 assert.ok(!JSON.stringify(result).includes("PRIVATE"));
 if(result.status==="success")assert.equal(result.items[0].status,"new");
});
test("detail signs only a validated own screenshot using the authenticated client",async()=>{
 reset();const result=await history.getMyFeedbackEntry(id,viewer);assert.equal(result.status,"success");
 assert.ok(!JSON.stringify(result).includes("PRIVATE"));assert.equal(f.signed.length,1);
 assert.equal(f.signed[0].bucket,"feedback-screenshots");assert.equal(f.signed[0].seconds,600);
 if(result.status==="success")assert.equal(result.entry.screenshotUrl,f.signedUrl);
});
test("missing and unrelated feedback use not-found; malformed data and service failures remain errors",async()=>{
 reset();f.entry=null;assert.equal((await history.getMyFeedbackEntry(id,viewer)).status,"not_found");
 reset();assert.equal((await history.getMyFeedbackEntry("../other",viewer)).status,"not_found");assert.equal(f.calls.length,0);
 reset();f.entry={...f.entry as object,status:"admin-only"};assert.equal((await history.getMyFeedbackEntry(id,viewer)).status,"error");
 reset();f.error=true;assert.equal((await history.getMyFeedbackHistory(1)).status,"error");
 reset();f.throwing=true;assert.equal((await history.getMyFeedbackEntry(id,viewer)).status,"error");
 reset();f.list={items:[],page:1,page_size:1000,total_count:0};assert.equal((await history.getMyFeedbackHistory(1)).status,"error");
});
test("nullable URLs and failed or unowned screenshots keep the report readable without unsafe links",async()=>{
 reset();f.entry={...f.entry as object,current_page_url:null,screenshot_path:null};
 let result=await history.getMyFeedbackEntry(id,viewer);assert.equal(result.status,"success");
 if(result.status==="success"){assert.equal(result.entry.pageUrl,null);assert.equal(result.entry.hasScreenshot,false);}
 reset();f.entry={...f.entry as object,current_page_url:"https://outside.test",screenshot_path:"another-account/private.png"};
 result=await history.getMyFeedbackEntry(id,viewer);assert.equal(result.status,"success");assert.equal(f.signed.length,0);
 if(result.status==="success"){assert.equal(result.entry.pageUrl,null);assert.equal(result.entry.screenshotUrl,null);}
 reset();f.signError=true;result=await history.getMyFeedbackEntry(id,viewer);assert.equal(result.status,"success");
 if(result.status==="success"){assert.equal(result.entry.hasScreenshot,true);assert.equal(result.entry.screenshotUrl,null);}
});
test("a new read reflects status changes and omits administrator notes",async()=>{
 reset();let result=await history.getMyFeedbackEntry(id,viewer);
 assert.equal(result.status==="success"?result.entry.status:"error","new");
 f.entry={...f.entry as object,status:"reviewing",internal_notes:"PRIVATE STATUS NOTE"};
 result=await history.getMyFeedbackEntry(id,viewer);
 assert.equal(result.status==="success"?result.entry.status:"error","reviewing");
 assert.ok(!JSON.stringify(result).includes("PRIVATE"));
});

test("the sender receives the explicit reply while internal notes and reviewer identity are stripped",async()=>{
 reset();f.entry={...f.entry as object,has_reply:true,user_reply:"Thanks. We have fixed this.",
  user_reply_updated_at:"2026-12-09T13:00:00Z",internal_notes:"PRIVATE NOTE",reviewed_by:"PRIVATE ADMIN"};
 const result=await history.getMyFeedbackEntry(id,viewer);assert.equal(result.status,"success");
 if(result.status==="success"){
  assert.equal(result.entry.userReply,"Thanks. We have fixed this.");assert.equal(result.entry.hasReply,true);
  assert.equal(result.entry.replyUpdatedAt,"2026-12-09T13:00:00Z");
 }
 assert.ok(!JSON.stringify(result).includes("PRIVATE"));
 f.list={items:[{...row,has_reply:true,user_reply_updated_at:"2026-12-09T13:00:00Z",preview:"Report"}],page:1,page_size:20,total_count:1};
 const list=await history.getMyFeedbackHistory(1);assert.equal(list.status,"success");
 if(list.status==="success")assert.equal(list.items[0].hasReply,true);
});

test("malformed or inconsistent reply data fails closed",async()=>{
 for(const invalid of [
  {has_reply:true,user_reply:null,user_reply_updated_at:"2026-12-09T13:00:00Z"},
  {has_reply:true,user_reply:"Reply",user_reply_updated_at:null},
  {has_reply:true,user_reply:"Reply",user_reply_updated_at:"invalid"},
  {has_reply:true,user_reply:" ",user_reply_updated_at:"2026-12-09T13:00:00Z"},
  {has_reply:true,user_reply:"x".repeat(3001),user_reply_updated_at:"2026-12-09T13:00:00Z"},
  {has_reply:false,user_reply:"Hidden reply",user_reply_updated_at:null},
 ]){
  reset();f.entry={...f.entry as object,...invalid};assert.equal((await history.getMyFeedbackEntry(id,viewer)).status,"error");
 }
});
