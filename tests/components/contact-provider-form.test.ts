import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, expect, type Browser, type Page } from "@playwright/test";

// Real React form/action/reset behavior on about:blank only. Server actions,
// receipt storage and database outcomes are fixtures. All network is blocked.
const root = fileURLToPath(new URL("../../", import.meta.url));
const fixtureSource = String.raw`
import React,{useState,startTransition} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {ContactProviderForm} from '@/components/providers/contact-provider-form';
const initial={userId:'99000000-0000-4000-8000-000000000001',providerId:'99000000-0000-4000-8100-000000000011',defaultName:'Customer',defaultEmail:'reply@example.invalid',defaultSubject:'Inquiry',returnPath:'/providers/fixture'};
window.__values=new Map();window.__records=new Map();window.__submits=[];window.__recoveries=[];window.__generated=0;window.__resets=0;
Object.defineProperty(window,'sessionStorage',{configurable:true,value:{
 getItem:key=>{if(window.__blockReads)throw Error('storage blocked');return window.__values.get(key)??null},
 setItem:(key,value)=>{if(window.__blockWrites)throw Error('storage full');window.__values.set(key,value)}
}});
Object.defineProperty(window.crypto,'randomUUID',{configurable:true,value:()=>{window.__generated++;return '99000000-0000-4000-8200-'+String(window.__generated).padStart(12,'0')}});
document.addEventListener('reset',()=>window.__resets++,true);
function saved(data){
 const submissionId=data.submissionId;const providerId=data.providerId;
 return {status:'success',message:window.__emailFailed?'Your inquiry is saved. Its email notification needs attention; you do not need to submit the inquiry again.':'Your inquiry is saved. Its email notification is queued.',
  fieldErrors:{},submissionId,receipt:{submissionId,providerId,contactRequestId:'99000000-0000-4000-8300-'+submissionId.slice(-12),createdAt:'2026-12-04T00:00:00Z',created:true,deliveryMethod:'email',emailDeliveryStatus:window.__emailFailed?'failed':'pending'},
  conversationPath:'/dashboard?inquiry=99000000-0000-4000-8300-'+submissionId.slice(-12)+'#inquiries'};
}
window.__submit=async(previous,form)=>{
 const data=Object.fromEntries(form.entries());window.__submits.push(data);
 if(window.__holdCreate)await new Promise(resolve=>window.__releaseCreate=resolve);
 if(window.__mode==='validation')return {status:'error',message:'Please fix the highlighted fields.',fieldErrors:{message:'Review this message.'},submissionId:data.submissionId};
 if(window.__mode==='unknown-before')throw Error('connection lost before commit');
 const key=data.accountId+':'+data.submissionId;
 if(!window.__records.has(key))window.__records.set(key,saved(data));
 if(window.__holdAfterCommit)await new Promise(resolve=>window.__releaseAfterCommit=resolve);
 if(window.__mode==='unknown-after')throw Error('response lost after commit');
 if(window.__mode==='conflict')return {status:'conflict',message:'Already submitted with different details.',fieldErrors:{},submissionId:data.submissionId};
 return window.__records.get(key);
};
window.__recover=async(scope)=>{
 window.__recoveries.push(scope);
 if(window.__holdRecovery)await new Promise(resolve=>window.__releaseRecovery=resolve);
 if(window.__recoverFailure)return {status:'error',message:'We could not check your inquiry. Keep this page open and check its status again.'};
 const existing=window.__records.get(scope.userId+':'+scope.submissionId);
 return existing?{status:'found',state:{...existing,receipt:{...existing.receipt,created:false}}}:{status:'not_found'};
};
function Fixture({options}){
 const [props,setProps]=useState({...initial,...options});const [revision,setRevision]=useState(0);
 window.__refresh=delta=>startTransition(()=>setProps(current=>({...current,...delta})));
 window.__switchAccount=userId=>flushSync(()=>setProps(current=>({...current,userId})));
 window.__remount=()=>startTransition(()=>setRevision(value=>value+1));
 window.__reloadNow=()=>flushSync(()=>setRevision(value=>value+1));
 return <ContactProviderForm key={revision} {...props}/>;
}
window.__mount=options=>{
 window.__mode=options.mode||'success';window.__holdRecovery=options.holdRecovery||false;
 window.__blockReads=options.blockReads||false;window.__emailFailed=options.emailFailed||false;
 createRoot(document.getElementById('root')).render(<Fixture options={options}/>);
};
`;
let browser: Browser | undefined;
let bundle = "";
before(async () => {
  const result = await build({
    stdin: { contents: fixtureSource, loader: "tsx", resolveDir: root },
    bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic",
    tsconfig: root + "tsconfig.json", define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{ name: "offline-contact-actions", setup(builder) {
      builder.onResolve({ filter: /^@\/app\/providers\/contact-actions$/ }, () => ({ path: "actions", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "js",
        contents: "export const submitContactRequest=(...args)=>window.__submit(...args);export const recoverContactRequest=(...args)=>window.__recover(...args);" }));
    } }],
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); });
const send = (page: Page) => page.getByRole("button", { name: "Send message", exact: true });
const body = (page: Page) => page.getByLabel("Message", { exact: true });
const id = (page: Page) => page.locator('[name="submissionId"]').inputValue();
async function fixture(options: Record<string, unknown>, run: (page: Page) => Promise<void>) {
  assert.ok(browser);
  const page = await browser.newPage();
  page.setDefaultTimeout(5_000);
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  await page.route("**/*", route => route.abort());
  try {
    await page.setContent("<!doctype html><html><body><div id='root'></div></body></html>");
    await page.addScriptTag({ content: bundle });
    await page.evaluate("window.__mount(" + JSON.stringify(options) + ")");
    await expect(page.getByRole("heading", { name: "Send an inquiry" })).toBeVisible();
    await run(page);
    assert.equal(page.url(), "about:blank");
    assert.deepEqual(requests, []);
  } finally { await page.close(); }
}

test("send stays disabled until the stable ID and authenticated receipt check are ready", async () => {
  await fixture({ holdRecovery: true }, async page => {
    await expect(send(page)).toBeDisabled();
    await page.waitForFunction("window.__recoveries.length === 1");
    assert.equal(await page.evaluate("window.__submits.length"), 0);
    await page.evaluate("window.__releaseRecovery()");
    await expect(send(page)).toBeEnabled();
    assert.match(await id(page), /^[a-f0-9-]{36}$/);
    assert.equal(await page.evaluate("window.__generated"), 1);
  });
});

test("a saved inquiry keeps its receipt, draft and disabled submit through rerender and remount", async () => {
  await fixture({}, async page => {
    await expect(send(page)).toBeEnabled();
    const original = await id(page);
    await body(page).fill("Keep this original inquiry");
    await send(page).click();
    await expect(page.getByRole("status")).toContainText("saved");
    await expect(page.getByRole("button", { name: "Inquiry saved", exact: true })).toBeDisabled();
    await expect(page.getByRole("link", { name: "Open your conversation" })).toHaveAttribute("href", /\/dashboard\?inquiry=.*#inquiries$/);
    await page.waitForFunction("window.__resets > 0");
    await expect(body(page)).toHaveValue("Keep this original inquiry");
    await page.evaluate("window.__refresh({defaultName:'New server name'})");
    assert.equal(await id(page), original);
    // The old saved button can still match while React schedules the remount.
    const recoveries = await page.evaluate<number>("window.__recoveries.length");
    await page.evaluate("window.__remount()");
    await expect.poll(() => page.evaluate("window.__recoveries.length")).toBeGreaterThan(recoveries);
    await expect(page.getByRole("button", { name: "Inquiry saved", exact: true })).toBeDisabled();
    assert.equal(await id(page), original);
    await expect(body(page)).toHaveCount(0);
    assert.equal(await page.evaluate("window.__generated"), 1);
    assert.equal(await page.evaluate("window.__submits.length"), 1);
    const stored = await page.evaluate("JSON.parse([...window.__values.values()][0])") as Record<string, unknown>;
    assert.deepEqual(Object.keys(stored).sort(), ["contactRequestId", "status", "submissionId", "version"]);
  });
});

test("server validation failure and unrelated refresh preserve edited fields and the same ID", async () => {
  await fixture({ mode: "validation" }, async page => {
    await expect(send(page)).toBeEnabled();
    const original = await id(page);
    await page.getByLabel("Name", { exact: true }).fill("Edited customer");
    await body(page).fill("Keep the failed draft");
    await send(page).click();
    await expect(page.getByText("Review this message.", { exact: true })).toBeVisible();
    await page.waitForFunction("window.__resets > 0");
    await page.evaluate("window.__refresh({defaultName:'Stale server default',defaultEmail:'other@example.invalid'})");
    await expect(body(page)).toHaveValue("Keep the failed draft");
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Edited customer");
    assert.equal(await id(page), original);
    await expect(send(page)).toBeEnabled();
    assert.equal(await page.evaluate("window.__records.size"), 0);
  });
});

test("lost response after commit recovers the receipt and never creates another intent", async () => {
  await fixture({ mode: "unknown-after" }, async page => {
    await expect(send(page)).toBeEnabled();
    const original = await id(page);
    await body(page).fill("Committed but response lost");
    await send(page).click();
    await expect(page.getByRole("button", { name: "Inquiry saved", exact: true })).toBeDisabled();
    await expect(page.getByRole("link", { name: "Open your conversation" })).toBeVisible();
    await expect(body(page)).toHaveValue("Committed but response lost");
    assert.equal(await id(page), original);
    assert.equal(await page.evaluate("window.__records.size"), 1);
    assert.equal(await page.evaluate("window.__generated"), 1);
    assert.equal(await page.evaluate("window.__submits.length"), 1);
  });
});

test("unknown outcome with unavailable recovery blocks send until status can be checked, retaining the key", async () => {
  await fixture({ mode: "unknown-before" }, async page => {
    await expect(send(page)).toBeEnabled();
    const original = await id(page);
    await body(page).fill("Retry this same inquiry");
    await page.evaluate("window.__recoverFailure=true");
    await send(page).click();
    await expect(page.getByRole("button", { name: "Check inquiry status" })).toBeVisible();
    await expect(send(page)).toBeDisabled();
    await expect(body(page)).toHaveValue("Retry this same inquiry");
    await expect(body(page)).toHaveAttribute("readonly", "");
    await expect(body(page)).toBeEnabled(); // Remains focusable for copying.
    await page.evaluate("window.__recoverFailure=false;window.__mode='success'");
    await page.getByRole("button", { name: "Check inquiry status" }).click();
    await expect(send(page)).toBeEnabled();
    assert.equal(await id(page), original);
    await send(page).click();
    await expect(page.getByRole("button", { name: "Inquiry saved", exact: true })).toBeDisabled();
    assert.equal(await page.evaluate("window.__records.size"), 1);
    assert.equal(await page.evaluate("window.__generated"), 1);
    assert.deepEqual(await page.evaluate("window.__submits.map(value=>value.submissionId)"), [original, original]);
  });
});

test("reload after commit recovers the original receipt while the old response is still missing", async () => {
  await fixture({}, async page => {
    await expect(send(page)).toBeEnabled();
    const original = await id(page);
    await body(page).fill("Committed before reload");
    await page.evaluate("window.__holdAfterCommit=true");
    await send(page).click();
    await page.waitForFunction("window.__records.size === 1");
    await page.evaluate("window.__reloadNow()");
    await expect(page.getByRole("button", { name: "Inquiry saved", exact: true })).toBeDisabled();
    assert.equal(await id(page), original);
    await expect(page.getByRole("link", { name: "Open your conversation" })).toBeVisible();
    await page.evaluate("window.__releaseAfterCommit()");
    assert.equal(await page.evaluate("window.__generated"), 1);
    assert.equal(await page.evaluate("window.__submits.length"), 1);
  });
});

test("conflict recovery preserves unsent edits; only explicit send-another clears and rotates the intent", async () => {
  await fixture({ mode: "conflict" }, async page => {
    await expect(send(page)).toBeEnabled();
    const original = await id(page);
    await body(page).fill("Copy this unsent changed text");
    await send(page).click();
    await expect(page.getByRole("alert")).toContainText("current edits have not been sent");
    await expect(body(page)).toHaveValue("Copy this unsent changed text");
    await expect(body(page)).toHaveAttribute("readonly", "");
    await page.getByRole("button", { name: "Send another inquiry" }).click();
    await expect(send(page)).toBeEnabled();
    assert.notEqual(await id(page), original);
    await expect(body(page)).toHaveValue("");
    await expect(body(page)).not.toHaveAttribute("readonly", "");
    assert.equal(await page.evaluate("window.__generated"), 2);
    assert.equal(await page.evaluate("window.__submits.length"), 1);
  });
});

test("rapid repeated submission cannot create twice or lose the saved state", async () => {
  await fixture({}, async page => {
    await expect(send(page)).toBeEnabled();
    await body(page).fill("Only one inquiry");
    await page.evaluate("window.__holdCreate=true;document.querySelector('form').requestSubmit();document.querySelector('form').requestSubmit()");
    await page.waitForFunction("window.__submits.length === 1");
    await page.evaluate("window.__releaseCreate()");
    await expect(page.getByRole("button", { name: "Inquiry saved", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Send another inquiry" })).toBeVisible();
    assert.equal(await page.evaluate("window.__submits.length"), 1);
    assert.equal(await page.evaluate("window.__records.size"), 1);
    assert.equal(await page.evaluate("window.__generated"), 1);
  });
});

test("blocked storage cannot enable send or generate an unstored submission", async () => {
  await fixture({ blockReads: true }, async page => {
    await expect(page.getByRole("button", { name: "Check inquiry status" })).toBeVisible();
    await expect(send(page)).toBeDisabled();
    assert.equal(await page.evaluate("window.__submits.length"), 0);
    assert.equal(await page.evaluate("window.__generated"), 0);
  });
});

test("losing stored pending identity fails closed and never silently rotates on check-status", async () => {
  await fixture({}, async page => {
    await expect(send(page)).toBeEnabled();
    const original = await id(page);
    await body(page).fill("Keep this draft when storage is lost");
    await page.evaluate("window.__values.clear()");
    await send(page).click();
    await expect(page.getByRole("button", { name: "Check inquiry status" })).toBeVisible();
    await page.getByRole("button", { name: "Check inquiry status" }).click();
    await expect(send(page)).toBeDisabled();
    await expect(body(page)).toHaveValue("Keep this draft when storage is lost");
    assert.equal(await id(page), original);
    assert.equal(await page.evaluate("window.__generated"), 1);
    assert.equal(await page.evaluate("window.__submits.length"), 0);
  });
});

test("a saved receipt storage failure still shows the conversation without clearing text or allowing resubmission", async () => {
  await fixture({}, async page => {
    await expect(send(page)).toBeEnabled();
    const original = await id(page);
    await body(page).fill("Saved before storage filled");
    await page.evaluate("window.__blockWrites=true");
    await send(page).click();
    await expect(page.getByRole("link", { name: "Open your conversation" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("could not retain its receipt");
    await expect(page.getByRole("button", { name: "Inquiry saved", exact: true })).toBeDisabled();
    await expect(body(page)).toHaveValue("Saved before storage filled");
    assert.equal(await id(page), original);
    assert.equal(await page.evaluate("window.__generated"), 1);
    assert.equal(await page.evaluate("window.__submits.length"), 1);
  });
});

test("notification failure remains a saved inquiry and never invites resend to fix delivery", async () => {
  await fixture({ emailFailed: true }, async page => {
    await expect(send(page)).toBeEnabled();
    await body(page).fill("Saved with failed notification");
    await send(page).click();
    await expect(page.getByRole("status")).toContainText("do not need to submit the inquiry again");
    await expect(page.getByRole("button", { name: "Inquiry saved", exact: true })).toBeDisabled();
    assert.equal(await page.evaluate("window.__records.size"), 1);
  });
});

test("switching accounts gives the new account its own intent and ignores late old-account action results", async () => {
  await fixture({}, async page => {
    await expect(send(page)).toBeEnabled();
    const oldId = await id(page);
    await body(page).fill("Old account inquiry");
    await page.evaluate("window.__holdCreate=true");
    await send(page).click();
    await page.waitForFunction("window.__submits.length === 1");
    await page.evaluate("window.__switchAccount('99000000-0000-4000-8000-000000000002')");
    await expect(send(page)).toBeEnabled();
    const newId = await id(page);
    assert.notEqual(newId, oldId);
    await page.evaluate("window.__releaseCreate()");
    await page.waitForFunction("window.__records.size === 1");
    await expect(send(page)).toBeEnabled();
    assert.equal(await id(page), newId);
    await expect(body(page)).toHaveValue("");
    assert.equal(await page.evaluate("window.__submits.length"), 1);
  });
});
