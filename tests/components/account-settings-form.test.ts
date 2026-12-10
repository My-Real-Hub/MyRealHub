import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, expect, type Browser, type Page } from "@playwright/test";

// The real component on about:blank, with no app connection or account access.
const root = fileURLToPath(new URL("../../", import.meta.url));
const fixtureSource = `
import React, {useState, startTransition} from 'react';
import {createRoot} from 'react-dom/client';
import {AccountSettingsForm} from '@/components/settings/account-settings-form';

window.URL.createObjectURL=()=>'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6f1sAAAAASUVORK5CYII=';
window.__uploads=[];
window.__upload=async(file,account,purpose)=>{window.__uploads.push({account,purpose});if(window.__uploadFails)return {status:'error',message:'You have made several uploads. Try again in 10 minutes.'};return {status:'success',path:account+'/_r7/11111111-2222-4333-8444-555555555556.png',publicUrl:URL.createObjectURL(file)};};

const initial={settingsRevision:'1',accountId:'96000000-0000-4000-8000-000000000001',avatarPath:null,avatarUrl:null,bio:'Original biography',displayName:'Original name',email:'fixture@example.invalid',phone:'555-0100',roleLabel:'Customer'};
function Fixture({options}){const [props,setProps]=useState({...initial,...options});window.__refresh=next=>startTransition(()=>setProps(current=>({...current,...next})));return <AccountSettingsForm {...props}/>;}
window.__save=async(previous,data)=>{
 window.__calls++;window.__submitted=Object.fromEntries(data.entries());
 if(window.__hold) await new Promise(resolve=>window.__release=resolve);
 if(window.__conflict)return {status:'error',message:'Your account details changed. Copy your edits, then reload.',fieldErrors:{},reloadRequired:true};
 const revision=data.get('expectedSettingsRevision');
 if(window.__invalid){window.__invalid=false;return {status:'error',message:'Please fix the email.',fieldErrors:{email:'Invalid email'},revision};}
 return {status:'success',message:'Settings saved.',fieldErrors:{},revision:String(BigInt(revision)+1n)};
};
window.__mount=options=>{window.__calls=0;createRoot(document.getElementById('root')).render(<Fixture options={options}/>);};
`;
let browser: Browser | undefined;
let bundle = "";
before(async () => {
  const result = await build({
    stdin: { contents: fixtureSource, loader: "tsx", resolveDir: root },
    bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic",
    tsconfig: root + "tsconfig.json", define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{ name: "offline-account-actions", setup(builder) {
      builder.onResolve({ filter: /^@\/app\/settings\/actions$/ }, () => ({ path: "actions", namespace: "fixture" }));
      builder.onResolve({ filter: /^@\/lib\/supabase\/client$/ }, () => ({ path: "client", namespace: "fixture" }));
      builder.onResolve({ filter: /^@\/lib\/uploads\/client$/ }, () => ({ path: "uploads", namespace: "fixture" }));
      builder.onLoad({ filter: /^uploads$/, namespace: "fixture" }, () => ({ loader: "js", contents: "export const uploadControlledImage=(file,account,purpose)=>window.__upload(file,account,purpose);" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", contents: args.path === "actions"
        ? "export const saveAccountSettings=(...args)=>window.__save(...args);"
        : "export const getSupabaseClient=()=>{throw new Error('Network forbidden');};" }));
    } }],
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); });
async function fixture(options: Record<string, unknown>, run: (page: Page) => Promise<void>) {
  assert.ok(browser);
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  await page.route("**/*", route => route.abort());
  try {
    await page.setContent("<!doctype html><html><body><div id='root'></div></body></html>");
    await page.addScriptTag({ content: bundle });
    await page.evaluate("window.__mount(" + JSON.stringify(options) + ")");
    await expect(save(page)).toBeVisible();
    await run(page);
    assert.equal(page.url(), "about:blank");
    assert.deepEqual(requests, []);
  } finally { await page.close(); }
}
const save = (page: Page) => page.getByRole("button", { name: "Save account details", exact: true });
const revision = (page: Page) => page.locator('[name="expectedSettingsRevision"]');

test("account saves preserve edited values and adopt the returned version for repeat saves", async () => {
  await fixture({}, async page => {
    await page.getByLabel("Display name", { exact: true }).fill("Saved name");
    await page.getByLabel("Phone", { exact: true }).fill("555-0199");
    await save(page).click();
    await expect(revision(page)).toHaveValue("2");
    await expect(page.getByLabel("Display name", { exact: true })).toHaveValue("Saved name");
    await expect(page.getByLabel("Phone", { exact: true })).toHaveValue("555-0199");
    await save(page).click();
    await expect(revision(page)).toHaveValue("3");
  });
});
test("refreshed server props cannot attach a fresh version to old unsaved account inputs", async () => {
  await fixture({}, async page => {
    await page.getByRole("textbox", { name: /^Biography/ }).fill("Unsaved local biography");
    await page.evaluate("window.__refresh({settingsRevision:'2',bio:'Other tab biography',displayName:'Other tab name'})");
    await expect(revision(page)).toHaveValue("1");
    await expect(page.getByRole("textbox", { name: /^Biography/ })).toHaveValue("Unsaved local biography");
    await save(page).click();
    assert.equal(await page.evaluate("window.__submitted.expectedSettingsRevision"), "1");
  });
});
test("a conflict focuses the warning, preserves edits and requires reload before another save", async () => {
  await fixture({}, async page => {
    await page.getByRole("textbox", { name: /^Biography/ }).fill("Keep my edits");
    await page.evaluate("window.__conflict=true");
    await save(page).click();
    await expect(page.getByRole("alert")).toBeFocused();
    await expect(save(page)).toBeDisabled();
    await expect(page.getByRole("textbox", { name: /^Biography/ })).toHaveValue("Keep my edits");
    await expect(revision(page)).toHaveValue("1");
  });
});
test("validation failure after a successful save preserves its version and permits correction", async () => {
  await fixture({}, async page => {
    await save(page).click();
    await expect(revision(page)).toHaveValue("2");
    await page.evaluate("window.__invalid=true");
    await save(page).click();
    await expect(page.getByRole("alert").first()).toContainText("Please fix the email");
    await expect(revision(page)).toHaveValue("2");
    await expect(save(page)).toBeEnabled();
    await save(page).click();
    await expect(revision(page)).toHaveValue("3");
  });
});
test("edits typed while a save is pending remain in the account form", async () => {
  await fixture({}, async page => {
    await page.evaluate("window.__hold=true");
    await save(page).click();
    await page.getByLabel("Display name", { exact: true }).fill("Typed while saving");
    await page.evaluate("window.__release()");
    await expect(revision(page)).toHaveValue("2");
    await expect(page.getByLabel("Display name", { exact: true })).toHaveValue("Typed while saving");
  });
});
test("a missing account version disables saving until a valid snapshot is loaded", async () => {
  await fixture({ settingsRevision: null }, async page => {
    await expect(save(page)).toBeDisabled();
  });
});

test("photo uploads use the correct purpose and preserve the edited form on quota failure",async()=>{
  await fixture({}, async page => {
    const draft=page.getByLabel("Display name", {exact:true});await draft.fill("Keep these unsaved details");
    await page.evaluate("window.__uploadFails=true");
    await page.locator('input[type="file"]').setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:Buffer.from([1,2,3])});
    await expect(page.getByRole("alert").filter({hasText:"10 minutes"})).toBeVisible();
    await expect(draft).toHaveValue("Keep these unsaved details");
    await expect(page.locator('[name="profileImagePath"]')).toHaveValue("");
    await page.evaluate("window.__uploadFails=false");
    await page.locator('input[type="file"]').setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:Buffer.from([1,2,3])});
    await expect(page.locator('[name="profileImagePath"]')).toHaveValue(/\/_r7\//);
    const uploads=await page.evaluate("window.__uploads") as {purpose:string}[];
    assert.equal(uploads.length,2);assert.ok(uploads.every((row:{purpose:string})=>row.purpose==="account_avatar"));
  });
});
