import assert from "node:assert/strict";
import { before, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ComponentProps } from "react";
import { loadServerModule } from "./helpers/server-module";
import type * as ListPage from "../app/feedback/history/page";
import type * as DetailPage from "../app/feedback/history/[feedbackId]/page";
const id="b9810000-0000-4000-8000-000000000001";
const item={id,type:"bug",title:"My report",preview:"My report preview",status:"reviewing",
 createdAt:"2026-12-09T12:00:00Z",updatedAt:"2026-12-09T13:00:00Z",hasReply:false,replyUpdatedAt:null as string|null};
const f={allowed:true,calls:0,missing:false,error:false,reply:null as string|null};
let list:typeof ListPage,detail:typeof DetailPage;
before(async()=>{
 const mocks={
  "next/link":"export default function Link(props){return renderLink(props)}",
  "next/navigation":"export function notFound(){throw Error('NOT_FOUND')}",
  "@/lib/auth/session":"export async function requireProfileCapability(cap){if(cap!=='view_own_feedback'||!f.allowed)throw Error('LOGIN_REQUIRED');return {id:'b9810000-0000-4000-8100-000000000001'}}",
  "@/lib/feedback/history":String.raw`
   export const parseFeedbackHistoryPage=()=>1;
   export async function getMyFeedbackHistory(){f.calls++;return f.error?{status:'error'}:{status:'success',items:[item],page:1,pageSize:20,totalCount:21}}
   export async function getMyFeedbackEntry(){f.calls++;return f.missing?{status:'not_found'}:f.error?{status:'error'}:{status:'success',entry:{
    ...item,userReply:f.reply,description:'My full report',pageUrl:null,hasScreenshot:true,screenshotUrl:'https://storage.example.invalid/private?token=fixture'}}}`,
 };
 const renderLink=(props:ComponentProps<"a">)=>createElement("a",props);
 const context={f,item,renderLink,process:{env:{NODE_ENV:"production"}}};
 list=await loadServerModule<typeof ListPage>("app/feedback/history/page.tsx",mocks,context);
 detail=await loadServerModule<typeof DetailPage>("app/feedback/history/[feedbackId]/page.tsx",mocks,context);
});
function reset(){f.allowed=true;f.calls=0;f.missing=false;f.error=false;f.reply=null;item.hasReply=false;item.replyUpdatedAt=null;}
test("history renders a readable status, pagination and explicit status refresh",async()=>{
 reset();const html=renderToStaticMarkup(await list.default({searchParams:Promise.resolve({})}));
 assert.match(html,/My feedback/);assert.match(html,/Reviewing/);assert.match(html,/Refresh status/);
 assert.match(html,/method="get"/);assert.match(html,/feedback\/history\?page=2/);assert.match(html,new RegExp(id));
});
test("sent report detail can be reopened with status and its authorized screenshot",async()=>{
 reset();const html=renderToStaticMarkup(await detail.default({params:Promise.resolve({feedbackId:id})}));
 for(const text of ["My full report","Reviewing","View screenshot","Not provided","Back to My feedback","No reply yet."])assert.ok(html.includes(text),text);
 assert.match(html,/target="_blank"/);
});

test("sender details display a reply as escaped text and history marks it as received",async()=>{
 reset();item.hasReply=true;item.replyUpdatedAt="2026-12-09T14:00:00Z";f.reply="We fixed it. <script>alert('fixture')</script>";
 const html=renderToStaticMarkup(await detail.default({params:Promise.resolve({feedbackId:id})}));
 assert.match(html,/Reply from MyRealHub/);assert.match(html,/Reply updated/);assert.match(html,/We fixed it/);
 assert.match(html,/&lt;script&gt;/);assert.ok(!html.includes("<script>"));
 const listHtml=renderToStaticMarkup(await list.default({searchParams:Promise.resolve({})}));
 assert.match(listHtml,/Reply received/);assert.ok(!listHtml.includes("We fixed it"));
});
test("authentication runs before history data access",async()=>{
 reset();f.allowed=false;await assert.rejects(list.default({searchParams:Promise.resolve({})}),/LOGIN_REQUIRED/);
 await assert.rejects(detail.default({params:Promise.resolve({feedbackId:id})}),/LOGIN_REQUIRED/);assert.equal(f.calls,0);
});
test("unrelated and missing reports use the same not-found view while outages show a retry message",async()=>{
 reset();f.missing=true;await assert.rejects(detail.default({params:Promise.resolve({feedbackId:id})}),/NOT_FOUND/);
 reset();f.error=true;const html=renderToStaticMarkup(await list.default({searchParams:Promise.resolve({})}));
 assert.match(html,/could not be loaded/);assert.ok(!html.includes("haven’t sent"));
});
