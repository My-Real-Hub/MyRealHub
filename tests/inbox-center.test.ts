import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import { mergeInboxMessages, mergeInboxThread } from "../lib/messages/inbox-state";
import type { InboxThread } from "../lib/messages/inbox";
import type * as Messages from "../lib/messages";
import type { CurrentProfile } from "../lib/auth/session";

const id = "e1840000-0000-4000-8000-000000000001";
const oldId = "e1840000-0000-4000-8000-000000000130";
const f = { pageCalls: [] as unknown[], threadCalls: [] as string[], missing: false, error: false };
let messages: typeof Messages;
before(async () => {
  messages = await loadServerModule<typeof Messages>("lib/messages.ts", {
    "@/lib/supabase/server": `export const getServerSupabaseClient=async()=>({from:name=>{
      if(name!=='profiles')throw Error('Unexpected old inbox query');
      return {select:()=>({eq:()=>({maybeSingle:async()=>({data:{full_name:'Viewer',email:'viewer@example.invalid',avatar_url:null}})})})};}});`,
    "@/lib/messages/inbox": `export const getInboxPage=async input=>{f.pageCalls.push(input);return f.error?
      {status:'error',message:'Read unavailable'}:{status:'success',page:{mode:input.mode,items:[{id,threadKey:'c:'+id}],
      page:1,pageSize:25,totalCount:130,totalConversations:130,unreadCount:8}}};
      export const getInboxThread=async input=>{f.threadCalls.push(input.conversationId);return f.missing?{status:'not_found'}:
      {status:'success',thread:{summary:{id:input.conversationId,threadKey:'c:'+input.conversationId},messages:[],hasOlder:true,nextCursor:{id,createdAt:'2026-12-10T12:00:00Z'},pageSize:50}}};`,
  }, { f, id });
});
const profile = { id, role: "user", email: "viewer@example.invalid", fullName: "Viewer" } as CurrentProfile;
function reset() { f.pageCalls = []; f.threadCalls = []; f.missing = false; f.error = false; }

test("dashboard bootstrap uses complete server totals and loads only the selected message page", async () => {
  reset();
  const result = await messages.getConsumerConversationCenterData({ profile, selectedConversationId: null });
  assert.equal(result.total, 130); assert.equal(result.unreadCount, 8);
  assert.equal(result.inbox.pageSize, 25); assert.equal(result.selectedThread?.pageSize, 50);
  assert.deepEqual(f.threadCalls, [id]);
  assert.deepEqual(JSON.parse(JSON.stringify(f.pageCalls)), [{ mode: "consumer" }]);
});
test("an older shared inquiry link resolves independently of the first inbox page", async () => {
  reset();
  const result = await messages.getConsumerConversationCenterData({ profile, selectedConversationId: oldId });
  assert.equal(result.selectedThread?.summary.id, oldId);
  assert.equal(result.inbox.items[0].id, id); assert.deepEqual(f.threadCalls, [oldId]);
});
test("unavailable shared links and query failures stay visible without an old-limit fallback", async () => {
  reset(); f.missing = true;
  const missing = await messages.getConsumerConversationCenterData({ profile, selectedConversationId: oldId });
  assert.equal(missing.selectedThread, null); assert.match(missing.errorMessage ?? "", /unavailable/);
  reset(); f.error = true;
  const failed = await messages.getConsumerConversationCenterData({ profile, selectedConversationId: null });
  assert.equal(failed.inbox.items.length, 0); assert.equal(failed.errorMessage, "Read unavailable");
  assert.equal(f.threadCalls.length, 0);
});
test("provider without a listing gets an empty inbox without querying other listings", async () => {
  reset();
  const result = await messages.getProviderConversationCenterData({ profile: { ...profile, role: "provider" },
    providerProfile: null, selectedConversationId: oldId });
  assert.equal(result.total, 0); assert.equal(result.selectedThread, null);
  assert.equal(f.pageCalls.length, 0); assert.equal(f.threadCalls.length, 0);
});
function message(n: number, fraction: string): Messages.ConversationMessage {
  return { id: String(n), contactRequestId: id, senderUserId: null, senderName: "Fixture",
    senderEmail: null, senderAvatarUrl: null, body: "Body " + n, isOwn: false,
    createdAt: "2026-12-10T12:00:00." + fraction + "+00:00" };
}
test("overlapping history pages merge by message identity without losing microsecond order", () => {
  const first = message(2, "123455"), second = message(1, "123456"), third = message(3, "123457");
  const merged = mergeInboxMessages([third, second], [first, { ...second, body: "Updated body" }]);
  assert.deepEqual(merged.map(m => m.id), ["2", "1", "3"]); assert.equal(merged[1].body, "Updated body");
});
test("equal timestamps use IDs consistently and browser timestamps can merge with database pages", () => {
  const a = message(1, "123000"), b = message(2, "123000");
  const browser = { ...message(3, "124"), createdAt: "2026-12-10T12:00:00.124Z" };
  assert.deepEqual(mergeInboxMessages([b, browser], [a]).map(m => m.id), ["1", "2", "3"]);
});
test("overlapping latest-message windows preserve completed older-history progress", () => {
  const current = { summary: { id }, pageSize: 50, hasOlder: false, nextCursor: null,
    messages: [message(1, "123000"), message(2, "124000")] } as InboxThread;
  const incoming = { ...current, hasOlder: true, nextCursor: { id: "2", createdAt: current.messages[1].createdAt },
    messages: [current.messages[1], message(3, "125000")] };
  const merged = mergeInboxThread(current, incoming);
  assert.equal(merged.hasOlder, false); assert.equal(merged.nextCursor, null);
  assert.deepEqual(merged.messages.map(m => m.id), ["1", "2", "3"]);
});
test("a disjoint latest-message window keeps its cursor so intervening history stays reachable", () => {
  const current = { summary: { id }, pageSize: 50, hasOlder: false, nextCursor: null,
    messages: [message(1, "123000")] } as InboxThread;
  const incoming = { ...current, hasOlder: true, nextCursor: { id: "3", createdAt: "2026-12-10T12:00:00.125000Z" },
    messages: [message(3, "125000")] };
  const merged = mergeInboxThread(current, incoming);
  assert.equal(merged.hasOlder, true); assert.deepEqual(merged.nextCursor, incoming.nextCursor);
  assert.deepEqual(merged.messages.map(m => m.id), ["1", "3"]);
});
