import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { readFileSync, readdirSync } from "node:fs";
import { chromium, expect, type Browser, type Page } from "@playwright/test";

// Actual React components, synthetic data, blocked network and no real website.
const root = fileURLToPath(new URL("../../", import.meta.url));
let browser: Browser | undefined, bundle = "";
const source = `
import React from 'react';import {createRoot} from 'react-dom/client';
import {ConversationCenter} from '@/components/messages/conversation-center';
const account='e1850000-0000-4000-8000-000000000001';
const id=n=>'e1850000-0000-4000-8100-'+String(n).padStart(12,'0');
const index=input=>window.__representative===input?1:Number(input.slice(-12));
const summary=n=>({id:n===1&&window.__representative?window.__representative:id(n),
 threadKey:window.__mode==='provider'?'p:'+String(n).padStart(64,'0'):'c:'+id(n),
 providerProfileId:'e1850000-0000-4000-8200-000000000001',requestCount:window.__mode==='provider'&&n===1?130:1,
 subject:'Inquiry '+n,status:'new',deliveryMethod:'in_app',emailDeliveryStatus:'not_requested',emailDeliveryError:null,
 createdAt:'2026-12-01T12:00:00Z',updatedAt:'2026-12-10T12:00:00Z',lastMessageAt:'2026-12-10T12:00:00Z',
 providerLastReadAt:null,senderLastReadAt:null,preview:'Recent preview '+n,unread:n%31===0,lastSenderUserId:account,
 participant:{name:'Participant '+n,subtitle:null,avatarUrl:null,href:null},
 senderContact:window.__mode==='provider'?{email:'fixture@example.invalid',phone:null}:null});
const message=(n,body='History message '+n)=>({id:'e1850000-0000-4000-8300-'+String(n).padStart(12,'0'),
 contactRequestId:id(1),senderUserId:account,senderName:'Fixture sender',senderEmail:null,senderAvatarUrl:null,body,
 createdAt:'2026-12-10T11:00:00.123456+00:00',isOwn:false});
const thread=(n,older=false)=>({summary:summary(n),pageSize:50,hasOlder:n===1&&!older,
 nextCursor:n===1&&!older?{createdAt:'2026-12-10T11:00:00.123456+00:00',id:message(12).id}:null,
 messages:n===1?(older?Array.from({length:12},(_,i)=>message(i+1)):Array.from({length:50},(_,i)=>message(i+12))):
 [message(1000+n,'Thread '+n+' body')]});
window.__calls=[];window.__releases={};window.__pageFailure=false;window.__olderFailure=false;window.__mode='consumer';window.__initial=1;
window.__page=async input=>{
 window.__calls.push({kind:'page',input});
 if(input.query==='slow')await new Promise(resolve=>window.__releases.slow=resolve);
 if(window.__pageFailure)throw Error('Synthetic connection interruption');
 let rows=Array.from({length:130},(_,i)=>summary(i+1));
 if(input.query)rows=rows.filter(row=>input.query==='buried needle'||input.query==='slow'?row.subject==='Inquiry 130':
  input.query==='fast'?row.subject==='Inquiry 129':row.subject.toLowerCase().includes(input.query.toLowerCase()));
 if(input.unreadOnly)rows=rows.filter(row=>row.unread);
 const page=Math.max(1,Math.min(input.page,Math.ceil(rows.length/25)));
 return {status:'success',page:{mode:input.mode,page,pageSize:25,totalCount:rows.length,totalConversations:130,
  unreadCount:4,items:rows.slice((page-1)*25,page*25)}};
};
window.__open=async input=>{
 const n=index(input.conversationId);window.__calls.push({kind:'open',input});
 if(n===2&&window.__holdSecond)await new Promise(resolve=>window.__releases.second=resolve);
 const result=thread(n);result.summary.unread=false;return {status:'success',thread:result};
};
window.__older=async input=>{
 window.__calls.push({kind:'older',input});if(window.__olderFailure)throw Error('Synthetic connection interruption');
 return {status:'success',thread:thread(index(input.conversationId),true)};
};
window.__write=async input=>{
 window.__calls.push({kind:'write',input});const result=thread(index(input.conversationId));
 result.messages.push(message(9999,'Saved reply body'));
 return {status:'success',writeOutcome:'saved',message:'Message saved.',thread:result};
};
let instance;
window.__mount=()=>{
 instance?.unmount();instance=createRoot(document.getElementById('root'));
 const selected=thread(window.__initial);
 instance.render(<ConversationCenter appearance="workspace" data={{mode:window.__mode,viewer:{id:account,name:'Fixture viewer',email:null,avatarUrl:null},
  inbox:{mode:window.__mode,page:1,pageSize:25,totalCount:130,totalConversations:130,unreadCount:4,
   items:Array.from({length:25},(_,i)=>summary(i+1))},selectedThread:selected,total:130,unreadCount:4,errorMessage:null}}/>);
};
const storage=new Map();
Object.defineProperty(window,'sessionStorage',{value:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},configurable:true});
let operation=0;Object.defineProperty(window.crypto,'randomUUID',{value:()=>id(5000+(++operation)),configurable:true});
Object.defineProperty(window.crypto,'subtle',{value:{digest:async(_,bytes)=>{const out=new Uint8Array(32);bytes.forEach((b,i)=>out[i%32]=(out[i%32]+b)%256);return out.buffer}},configurable:true});
`;
before(async () => {
  const result = await build({ stdin: { contents: source, loader: "tsx", resolveDir: root },
    bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic",
    tsconfig: root + "tsconfig.json", define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{ name: "offline-inbox", setup(builder) {
      builder.onResolve({ filter: /^@\/app\/messages\/(inbox-actions|actions)$/ },
        args => ({ path: args.path.endsWith("inbox-actions") ? "inbox" : "writes", namespace: "fixture" }));
      builder.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", resolveDir: root,
        contents: args.path === "inbox"
          ? "export const loadInboxPage=input=>window.__page(input);export const openInboxThread=input=>window.__open(input);export const loadInboxThread=input=>window.__older(input);"
          : args.path === "writes"
            ? "export const sendConversationMessage=input=>window.__write(input);export const updateConversationStatus=input=>window.__write(input);export const recoverConversationWrite=async()=>({status:'not_found'});"
            : "import React from 'react';export default props=>React.createElement('a',props,props.children);" }));
    } }] });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); });
async function fixture(run: (page: Page) => Promise<void>, provider = false, initial = 1) {
  assert.ok(browser); const page = await browser.newPage(); page.setDefaultTimeout(5000);
  const requests: string[] = [], errors: string[] = [];
  page.on("request", r => requests.push(r.url())); page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => route.abort());
  try {
    await page.setContent("<!doctype html><html><head><style>[role=log]{height:260px;overflow:auto}textarea{display:block}</style></head><body><div id='root'></div></body></html>");
    await page.addScriptTag({ content: bundle });
    await page.evaluate(n => { (window as unknown as {__initial:number}).__initial = n; }, initial);
    if (provider) await page.evaluate("window.__mode='provider'");
    await page.evaluate("window.__mount()");
    await expect(reply(page)).toBeEditable();
    await run(page);
    assert.equal(page.url(), "about:blank"); assert.deepEqual(requests, []); assert.deepEqual(errors, []);
  } finally { await page.close(); }
}
const reply = (page: Page) => page.getByRole("textbox", { name: "Reply", exact: true });
const list = (page: Page) => page.getByRole("complementary", { name: "Conversation list" });
const item = (page: Page, n: number) => list(page).getByRole("button").filter({ has: page.getByText("Inquiry " + n, { exact: true }) });
async function search(page: Page, text: string) {
  await page.getByRole("searchbox", { name: "Search conversations" }).fill(text);
  await page.getByRole("button", { name: "Search inbox", exact: true }).click();
}

test("customer can navigate beyond 100 inquiries while keeping the open conversation and its draft", async () => {
  await fixture(async page => {
    await reply(page).fill("Keep first draft");
    for (let n = 2; n <= 6; n++) {
      await page.getByRole("button", { name: "Next page", exact: true }).click();
      await expect(list(page)).toContainText("Page " + n + " of 6");
    }
    await expect(reply(page)).toHaveValue("Keep first draft");
    await expect(item(page, 130)).toBeVisible(); await item(page, 130).click();
    await expect(page.getByRole("log")).toContainText("Thread 130 body"); await expect(reply(page)).toHaveValue("");
    await reply(page).fill("Old conversation draft");
    await search(page, "Inquiry 1"); await item(page, 1).click();
    await expect(reply(page)).toHaveValue("Keep first draft");
  });
});
test("search submits to the server and finds buried history outside previews and page one", async () => {
  await fixture(async page => {
    await search(page, "buried needle");
    await expect(item(page, 130)).toBeVisible(); await expect(list(page)).toContainText("Page 1 of 1");
    const queries = await page.evaluate("window.__calls.filter(c=>c.kind==='page').map(c=>c.input)") as {query:string}[];
    assert.equal(queries.at(-1)?.query, "buried needle");
    await item(page, 130).click(); await expect(page.getByRole("log")).toContainText("Thread 130 body");
    await search(page, "no matches");
    await expect(list(page)).toContainText("No conversations match");
    await expect(page.getByRole("log")).toContainText("Thread 130 body");
    await search(page, ""); await expect(item(page, 1)).toBeVisible();
  });
});
test("whole-inbox unread filtering resets the page without discarding the draft", async () => {
  await fixture(async page => {
    await reply(page).fill("Unread filter draft");
    await page.getByRole("button", { name: "Next page", exact: true }).click();
    await expect(list(page)).toContainText("Page 2 of 6");
    await page.getByRole("button", { name: "Unread only", exact: true }).click();
    await expect(list(page)).toContainText("Page 1 of 1");
    await expect(item(page, 124)).toBeVisible(); await expect(reply(page)).toHaveValue("Unread filter draft");
    await page.getByRole("button", { name: "Showing unread", exact: true }).click();
    await expect(list(page)).toContainText("Page 1 of 6");
  });
});
test("provider drafts and rejection notes stay with the stable thread when its primary inquiry changes", async () => {
  await fixture(async page => {
    await reply(page).fill("Original provider draft");
    await page.getByText("More inquiry actions", { exact: true }).click();
    await page.getByRole("textbox", { name: "Optional rejection note", exact: true }).fill("Keep provider note");
    await item(page, 2).click(); await expect(reply(page)).toHaveValue("");
    await reply(page).fill("Second provider draft");
    await page.evaluate("window.__representative='e1850000-0000-4000-8100-000000009999'");
    await search(page, "Inquiry 1"); await item(page, 1).click();
    await expect(reply(page)).toHaveValue("Original provider draft");
    await expect(page.getByRole("textbox", { name: "Optional rejection note", exact: true })).toHaveValue("Keep provider note");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(reply(page)).toHaveValue("");
    const target = await page.evaluate("window.__calls.find(c=>c.kind==='write').input.conversationId");
    assert.equal(target, "e1850000-0000-4000-8100-000000000001");
  }, true);
});
test("older history prepends without duplicate messages, lost drafts or a jump in reading position", async () => {
  await fixture(async page => {
    await reply(page).fill("History draft");
    await page.getByRole("log").evaluate(el => { el.scrollTop = 150; });
    const before = await page.getByRole("log").evaluate(el => ({height:el.scrollHeight,top:el.scrollTop}));
    await page.getByRole("button", { name: "Load older messages", exact: true }).click();
    await expect(page.getByRole("button", { name: "Load older messages", exact: true })).toHaveCount(0);
    await expect(page.getByRole("log").getByText(/^History message \d+$/)).toHaveCount(61);
    await expect(reply(page)).toHaveValue("History draft");
    await expect.poll(() => page.getByRole("log").evaluate(el => el.scrollTop)).toBeGreaterThan(before.top);
    const after = await page.getByRole("log").evaluate(el => ({height:el.scrollHeight,top:el.scrollTop}));
    assert.ok(Math.abs((after.top-before.top)-(after.height-before.height)) <= 2);
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(reply(page)).toHaveValue("");
    await expect(page.getByRole("log").getByText(/^History message \d+$/)).toHaveCount(61);
    await expect(page.getByRole("log").getByText("Saved reply body", {exact:true})).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Load older messages", exact: true })).toHaveCount(0);
  });
});
test("failed older-history requests retain the draft and retry the same cursor", async () => {
  await fixture(async page => {
    await reply(page).fill("Retry history draft"); await page.evaluate("window.__olderFailure=true");
    await page.getByRole("button", { name: "Load older messages", exact: true }).click();
    await expect(page.getByRole("alert")).toBeFocused(); await expect(reply(page)).toHaveValue("Retry history draft");
    await expect(page.getByRole("log").getByText(/^History message \d+$/)).toHaveCount(50);
    await page.evaluate("window.__olderFailure=false");
    await page.getByRole("button", { name: "Load older messages", exact: true }).click();
    await expect(page.getByRole("log").getByText(/^History message \d+$/)).toHaveCount(61);
    const cursors = await page.evaluate("window.__calls.filter(c=>c.kind==='older').map(c=>c.input.before)") as unknown[];
    assert.equal(cursors.length, 2); assert.deepEqual(cursors[0], cursors[1]);
  });
});
test("a failed page request preserves the current list, selection and draft", async () => {
  await fixture(async page => {
    await reply(page).fill("Failed search draft"); await page.evaluate("window.__pageFailure=true");
    await search(page, "buried needle"); await expect(page.getByRole("alert")).toBeFocused();
    await expect(item(page, 1)).toBeVisible(); await expect(reply(page)).toHaveValue("Failed search draft");
    await page.evaluate("window.__pageFailure=false"); await search(page, "buried needle");
    await expect(item(page, 130)).toBeVisible(); await expect(reply(page)).toHaveValue("Failed search draft");
  });
});
test("a slower superseded search cannot replace the latest search result", async () => {
  await fixture(async page => {
    await search(page, "slow");
    await expect.poll(() => page.evaluate("Boolean(window.__releases.slow)")).toBe(true);
    await search(page, "fast"); await expect(item(page, 129)).toBeVisible();
    await page.evaluate("window.__releases.slow()"); await expect(list(page)).not.toContainText("Inquiry 130");
    await expect(item(page, 129)).toBeVisible();
  });
});
test("rapid conversation selection ignores a late response from the previous conversation", async () => {
  await fixture(async page => {
    await page.evaluate("window.__holdSecond=true"); await item(page, 2).click();
    await expect.poll(() => page.evaluate("Boolean(window.__releases.second)")).toBe(true);
    await item(page, 3).click(); await expect(page.getByRole("log")).toContainText("Thread 3 body");
    await reply(page).fill("Third thread draft"); await page.evaluate("window.__releases.second()");
    await expect(page.getByRole("log")).toContainText("Thread 3 body");
    await expect(reply(page)).toHaveValue("Third thread draft");
  });
});
test("an opened shared link outside page one updates unread totals without inserting it into that page", async () => {
  await fixture(async page => {
    await expect(page.getByRole("log")).toContainText("Thread 124 body");
    await expect(page.getByText("3 unread", { exact: true })).toBeVisible();
    await expect(item(page, 124)).toHaveCount(0);
    await expect(list(page)).toContainText("Page 1 of 6");
  }, false, 124);
});

for (const [name, viewport, provider] of [
  ["consumer-desktop", { width: 1440, height: 1000 }, false],
  ["provider-mobile", { width: 390, height: 844 }, true],
] as const) {
  test("visual inbox controls: " + name, { skip: process.env.R8_INBOX_CAPTURE !== "1" }, async () => {
    await fixture(async page => {
      const chunks = root + ".next/static/chunks/";
      const css = readdirSync(chunks).filter(name => name.endsWith(".css"))
        .map(name => readFileSync(chunks + name, "utf8")).join("\n");
      assert.ok(css.length > 1000 && css.includes("--tw-"), "Run the current production build before visual checks");
      await page.setViewportSize(viewport);
      await page.addStyleTag({ content: css + "\n*{font-family:Arial,sans-serif!important}#root{max-width:1280px;margin:auto;padding:20px}[role=log]{height:340px}" });
      await expect(page.getByRole("button", { name: "Search inbox", exact: true })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Inbox pages" })).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({ path: root + "audit-artifacts/r8/checkpoint2/inbox-" + name + ".png", fullPage: true });
    }, provider);
  });
}
