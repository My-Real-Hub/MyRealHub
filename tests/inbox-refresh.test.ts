import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import { createInboxRefreshLoop, type RefreshOutcome } from "../lib/messages/refresh-loop";
import { parseInboxRefreshQuery, parseInboxRefreshSnapshot } from "../lib/messages/refresh-contract";
import type * as Refresh from "../lib/messages/inbox-refresh";
import type * as Route from "../app/api/messages/inbox/refresh/route";
import type * as Client from "../lib/messages/refresh-client";

const id = "e1860000-0000-4000-8000-000000000001";
const at = "2026-12-10T12:00:00.123456+00:00";
const mid = (n: number) => "e1860000-0000-4000-8100-" + String(n).padStart(12, "0");
const summary = { id, threadKey: "c:" + id, providerProfileId: "e1860000-0000-4000-8200-000000000001",
  requestCount: 1, subject: "Inquiry", status: "new", deliveryMethod: "in_app", emailDeliveryStatus: "not_requested",
  emailDeliveryError: null, createdAt: at, updatedAt: at, lastMessageAt: at, providerLastReadAt: null, senderLastReadAt: null,
  preview: "Latest", unread: true, lastSenderUserId: null, participant: { name: "Provider", subtitle: null, avatarUrl: null, href: null }, senderContact: null };
const message = (n: number) => ({ id: mid(n), contactRequestId: id, senderUserId: null, senderName: "Sender",
  senderEmail: null, senderAvatarUrl: null, body: "Reply " + n, createdAt: at, isOwn: false });
const f = { profile: { role: "user" } as {role:string}|null, count: 220, unavailable: false, failed: false,
  calls: [] as {name:string;input:Record<string,unknown>}[], transport: [] as {url:string;options:RequestInit}[] };
function page() { return { mode: "consumer", page: 1, pageSize: 25, totalCount: 1, totalConversations: 1, unreadCount: 1, items: [summary] }; }
function thread(input: {before?: {id:string}|null}) {
  const last = input.before ? Number(input.before.id.slice(-12)) - 1 : f.count;
  const first = Math.max(1, last - 49);
  return { summary, pageSize: 50, hasOlder: first > 1,
    nextCursor: first > 1 ? { id: mid(first), createdAt: at } : null,
    messages: Array.from({length:Math.max(0,last-first+1)},(_,i)=>message(first+i)) };
}
const input = () => ({ mode:"consumer" as const, page:1, query:"", unreadOnly:false, conversationId:id,
  after:{id:mid(10),createdAt:at},before:null });
let refresh:typeof Refresh, route:typeof Route, client:typeof Client;
before(async()=>{
  const mocks = {
    "@/lib/auth/session":"export const getCurrentProfile=async()=>f.profile;",
    "@/lib/messages/inbox":`export const getInboxPage=async input=>{f.calls.push({name:'page',input});
      return f.failed?{status:'error',message:'PRIVATE DATABASE'}:{status:'success',page:page()};};
      export const getInboxThread=async input=>{f.calls.push({name:'thread',input});
      return f.unavailable?{status:'not_found'}:{status:'success',thread:thread(input)};};`,
  };
  const context = { f, page, thread, Request, Response, TextEncoder, TextDecoder, ReadableStream };
  refresh=await loadServerModule<typeof Refresh>("lib/messages/inbox-refresh.ts",mocks,context);
  route=await loadServerModule<typeof Route>("app/api/messages/inbox/refresh/route.ts",mocks,context);
  client=await loadServerModule<typeof Client>("lib/messages/refresh-client.ts",{},{
    ...context, fetch:async(url:string,options:RequestInit)=>{
      f.transport.push({url,options});
      return new Response(JSON.stringify({status:"success",page:page(),threads:[thread({})],hasGap:true}),{status:200});
    },
  });
});
function reset() { f.profile={role:"user"};f.count=220;f.unavailable=false;f.failed=false;f.calls=[];f.transport=[]; }
function request(body: unknown, headers:Record<string,string>={}) {
  return new Request("http://localhost:55999/api/messages/inbox/refresh",{method:"POST",
    headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
}
test("refresh input accepts bounded page/anchor/continuation pairs without a caller-selected owner",()=>{
  assert.ok(parseInboxRefreshQuery(input()));
  assert.ok(parseInboxRefreshQuery({...input(),before:{id:mid(71),createdAt:at}}));
  assert.equal(parseInboxRefreshQuery({...input(),before:{id:mid(10),createdAt:at}}),null);
  for(const bad of [{...input(),after:{id:"bad",createdAt:at}},{...input(),query:"x".repeat(201)},
    {...input(),conversationId:null},{...input(),after:null,before:{id:mid(71),createdAt:at}}])
    assert.equal(parseInboxRefreshQuery(bad),null);
  assert.ok(!("owner" in parseInboxRefreshQuery({...input(),owner:"unrelated"})!));
});
test("a refresh fetches at most three bounded pages and exposes a resumable gap",async()=>{
  reset();const result=await refresh.getInboxRefresh(input());
  assert.equal(result.status,"success");
  if(result.status!=="success")return;
  assert.equal(result.threads.length,3);assert.equal(result.threads[0].messages.length,50);
  assert.equal(result.threads[2].nextCursor?.id,mid(71));assert.equal(result.hasGap,true);
  assert.equal(f.calls.filter(c=>c.name==="thread").length,3);
});
test("continuation reaches the original anchor without skipping equal-timestamp messages",async()=>{
  reset();const next={...input(),before:{id:mid(71),createdAt:at}};
  const result=await refresh.getInboxRefresh(next);
  assert.equal(result.status,"success");if(result.status!=="success")return;
  assert.equal(result.threads.length,2);assert.equal(result.hasGap,false);
  assert.equal(result.threads[0].messages[0].id,mid(21));assert.equal(result.threads[1].messages[0].id,mid(1));
  assert.ok(parseInboxRefreshSnapshot(result,next));
});
test("page-only refresh makes no selected-thread read or mutation",async()=>{
  reset();const result=await refresh.getInboxRefresh({...input(),conversationId:null,after:null});
  assert.equal(result.status,"success");if(result.status==="success"){assert.equal(result.threads.length,0);assert.equal(result.hasGap,false);}
  assert.deepEqual(f.calls.map(c=>c.name),["page"]);
});
test("shared response validation rejects gaps, duplicate pages and private-field injection",async()=>{
  reset();const result=await refresh.getInboxRefresh(input());assert.equal(result.status,"success");
  if(result.status!=="success")return;
  assert.ok(parseInboxRefreshSnapshot(result,input()));
  assert.equal(parseInboxRefreshSnapshot({...result,hasGap:false},input()),null);
  assert.equal(parseInboxRefreshSnapshot({...result,threads:[result.threads[0],result.threads[0]]},input()),null);
  assert.equal(parseInboxRefreshSnapshot({...result,threads:[...result.threads,result.threads[2]]},input()),null);
  const safe=parseInboxRefreshSnapshot({...result,private:"PRIVATE",page:{...result.page,private:"PRIVATE"}},input());
  assert.ok(safe);assert.ok(!JSON.stringify(safe).includes("PRIVATE"));
});
test("refresh route enforces session/mode and never returns private diagnostic text",async()=>{
  reset();f.profile=null;assert.equal((await route.POST(request(input()))).status,401);assert.equal(f.calls.length,0);
  f.profile={role:"admin"};assert.equal((await route.POST(request(input()))).status,403);
  f.profile={role:"user"};assert.equal((await route.POST(request({...input(),mode:"provider"}))).status,403);
  f.failed=true;const failed=await route.POST(request(input()));assert.equal(failed.status,503);
  assert.ok(!(await failed.text()).includes("PRIVATE"));
});
test("refresh route rejects cross-origin, oversized and malformed bodies before database reads",async()=>{
  reset();
  assert.equal((await route.POST(request(input(),{Origin:"https://unrelated.invalid"}))).status,403);
  assert.equal((await route.POST(request(input(),{"Sec-Fetch-Site":"cross-site"}))).status,403);
  assert.equal((await route.POST(request(input(),{"Content-Type":"text/plain"}))).status,415);
  assert.equal((await route.POST(request({value:"x".repeat(3000)}))).status,413);
  assert.equal((await route.POST(request({mode:"consumer",page:-1}))).status,400);assert.equal(f.calls.length,0);
});
test("refresh responses are private and uncached; absent and unrelated threads share the same response",async()=>{
  reset();const ok=await route.POST(request(input()));assert.equal(ok.status,200);
  assert.equal(ok.headers.get("cache-control"),"private, no-store");assert.equal(ok.headers.get("vary"),"Cookie");
  f.unavailable=true;const missing=await route.POST(request(input()));const unrelated=await route.POST(request({...input(),conversationId:mid(999)}));
  assert.equal(missing.status,404);assert.equal(unrelated.status,404);assert.equal(await missing.text(),await unrelated.text());
});
test("refresh transport uses same-origin credentials, an abort signal and private POST body",async()=>{
  reset();const controller=new AbortController();const result=await client.fetchInboxRefresh(input(),controller.signal);
  assert.equal(result.status,"success");assert.equal(f.transport.length,1);
  const call=f.transport[0];assert.equal(call.url,"/api/messages/inbox/refresh");
  assert.equal(call.options.method,"POST");assert.equal(call.options.credentials,"same-origin");
  assert.equal(call.options.cache,"no-store");assert.equal(call.options.signal,controller.signal);
  assert.ok(!JSON.stringify(call.options.headers).toLowerCase().includes("authorization"));
});

function scheduler() {
  let available=true,ready=true,calls=0,cancels=0;
  let outcome:RefreshOutcome="success",release:((outcome:RefreshOutcome)=>void)|null=null,hold=false,seq=0;
  const timers=new Map<ReturnType<typeof setTimeout>,{callback:()=>void;delay:number}>();
  const loop=createInboxRefreshLoop({available:()=>available,ready:()=>ready,cancel:()=>{cancels++},
    run:async()=>{calls++;return hold?await new Promise<RefreshOutcome>(resolve=>{release=resolve}):outcome},
    setTimer:(callback,delay)=>{const id=++seq as unknown as ReturnType<typeof setTimeout>;timers.set(id,{callback,delay});return id},
    clearTimer:id=>{timers.delete(id)}});
  return {loop,timers,get calls(){return calls},get cancels(){return cancels},
    available:(v:boolean)=>{available=v},ready:(v:boolean)=>{ready=v},outcome:(v:RefreshOutcome)=>{outcome=v},
    hold:()=>{hold=true},release:()=>{hold=false;release?.(outcome)},
    delay:()=>[...timers.values()][0]?.delay,
    tick:async()=>{const [id,timer]=[...timers][0];timers.delete(id);timer.callback();await Promise.resolve();await Promise.resolve();await Promise.resolve();},
  };
}
test("polling waits 15 seconds and backs off failures without overlapping attempts",async()=>{
  const s=scheduler();assert.equal(s.delay(),15000);s.outcome("error");
  await s.tick();assert.equal(s.delay(),30000);await s.tick();assert.equal(s.delay(),60000);
  await s.tick();assert.equal(s.delay(),120000);s.outcome("success");await s.tick();assert.equal(s.delay(),15000);s.loop.stop();
});
test("hidden/offline pause cancels requests and wake resumes exactly one check",async()=>{
  const s=scheduler();s.available(false);s.loop.pause();assert.equal(s.timers.size,0);assert.equal(s.cancels,1);
  await s.loop.now();assert.equal(s.calls,0);s.available(true);s.loop.wake();assert.equal(s.delay(),0);
  await s.tick();assert.equal(s.calls,1);assert.equal(s.delay(),15000);s.loop.stop();
});
test("pending writes/navigation defer refresh and concurrent triggers do not start another request",async()=>{
  const s=scheduler();s.ready(false);await s.loop.now();assert.equal(s.calls,0);
  s.ready(true);s.hold();const first=s.loop.now();await s.loop.now();assert.equal(s.calls,1);
  s.release();await first;assert.equal(s.delay(),0);await s.tick();assert.equal(s.calls,2);s.loop.stop();
});
test("gap catch-up is paced and yields after ten chunks; expired sessions stop automatic retries",async()=>{
  const s=scheduler();s.outcome("more");for(let n=0;n<9;n++){await s.tick();assert.equal(s.delay(),250);}
  await s.tick();assert.equal(s.delay(),15000);s.outcome("expired");await s.tick();assert.equal(s.timers.size,0);
  s.outcome("success");await s.loop.now();assert.equal(s.delay(),15000);s.loop.stop();
});
test("unmount cancellation prevents a late result from scheduling further work",async()=>{
  const s=scheduler();s.hold();const pending=s.loop.now();s.loop.stop();s.release();await pending;
  assert.equal(s.timers.size,0);assert.equal(s.cancels,1);
});
