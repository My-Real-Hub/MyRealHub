import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, expect, type Browser, type Page } from "@playwright/test";

// Render the real form on about:blank. Actions and route refreshes are local
// fixtures; all network requests are blocked, with no app or account access.
const root = fileURLToPath(new URL("../../", import.meta.url));
const fixtureSource = `
import React, {useState, startTransition} from 'react';
import {createRoot} from 'react-dom/client';
import {ProviderCommunicationPreferencesForm} from '@/components/settings/provider-communication-preferences-form';
const initial={acceptNewInquiries:true,contactDeliveryMethod:'in_app',newMessageEmailEnabled:true,notificationEmail:'original@example.invalid',providerProfileId:'96000000-0000-4000-8000-000000000002'};
function Fixture({options}) {
 const [props,setProps]=useState({...initial,...options});
 window.__props=props;
 window.__refresh=next=>startTransition(()=>setProps(current=>({...current,...next})));
 return <><input aria-label="Unrelated unsaved setting" defaultValue="Unrelated original"/><ProviderCommunicationPreferencesForm {...props}/></>;
}
window.__save=async(previous,data)=>{
 window.__submitted=Object.fromEntries(data.entries());
 if(window.__hold)await new Promise(resolve=>window.__release=resolve);
 if(window.__fail)return {status:'error',message:'Preferences could not be saved.',fieldErrors:{notificationEmail:'Review the email address.'}};
 window.__saved={acceptNewInquiries:data.get('acceptNewInquiries')==='on',contactDeliveryMethod:data.get('contactDeliveryMethod'),newMessageEmailEnabled:data.get('newMessageEmailEnabled')==='on',notificationEmail:String(data.get('notificationEmail')).trim().toLowerCase()};
 if(window.__timing==='before')window.__refresh(window.__saved);
 if(window.__timing==='after')setTimeout(()=>window.__refresh(window.__saved),25);
 return {status:'success',message:'Inquiry preferences saved.',fieldErrors:{}};
};
window.__routerRefresh=()=>{window.__refreshCalls++;if(window.__saved)window.__refresh(window.__saved);};
window.__mount=options=>{window.__refreshCalls=0;window.__resets=0;window.__timing=options.timing||'none';createRoot(document.getElementById('root')).render(<Fixture options={options}/>);};
`;

let browser: Browser | undefined;
let bundle = "";
before(async () => {
  const result = await build({
    stdin: { contents: fixtureSource, loader: "tsx", resolveDir: root },
    bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic",
    tsconfig: root + "tsconfig.json", define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{ name: "offline-inquiry-preferences", setup(builder) {
      builder.onResolve({ filter: /^@\/app\/settings\/actions$/ }, () => ({ path: "actions", namespace: "fixture" }));
      builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "router", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", contents: args.path === "actions"
        ? "export const saveProviderCommunicationPreferences=(...args)=>window.__save(...args);"
        : "const router={refresh:()=>window.__routerRefresh()};export const useRouter=()=>router;" }));
    } }],
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); });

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
    await expect(save(page)).toBeVisible();
    await page.evaluate("document.querySelector('form').addEventListener('reset',()=>window.__resets++)");
    await run(page);
    assert.equal(page.url(), "about:blank");
    assert.deepEqual(requests, []);
  } finally { await page.close(); }
}
const save = (page: Page) => page.getByRole("button", { name: "Save inquiry preferences", exact: true });
const alerts = (page: Page) => page.locator('[name="newMessageEmailEnabled"]');
const recipient = (page: Page) => page.locator('[name="notificationEmail"]');
const toggleAlerts = (page: Page) => page.getByText("Email alerts for inbox inquiries", { exact: true }).click();

test("turning inbox alerts off stays off after a successful save", async () => {
  await fixture({}, async page => {
    await toggleAlerts(page);
    await expect(alerts(page)).not.toBeChecked();
    await save(page).click();
    await expect(page.getByRole("status")).toHaveText("Inquiry preferences saved.");
    await page.waitForFunction("window.__resets > 0");
    assert.equal(await page.evaluate("window.__submitted.newMessageEmailEnabled"), undefined);
    await expect(alerts(page)).not.toBeChecked();
    assert.equal(await page.evaluate("window.__refreshCalls"), 1);
  });
});

test("turning alerts on and off repeatedly survives server refresh timing", async t => {
  for (const timing of ["before", "after"]) {
    await t.test(timing, async () => {
      await fixture({ newMessageEmailEnabled: false, timing }, async page => {
        for (const enabled of [true, false, true]) {
          await toggleAlerts(page);
          const oldResets = await page.evaluate("window.__resets") as number;
          await save(page).click();
          await page.waitForFunction(count => (window as unknown as { __resets: number }).__resets > count, oldResets);
          await expect(alerts(page)).toBeChecked({ checked: enabled });
          await page.waitForFunction(value => (window as unknown as { __props: { newMessageEmailEnabled: boolean } }).__props.newMessageEmailEnabled === value, enabled);
          await expect(alerts(page)).toBeChecked({ checked: enabled });
        }
        assert.equal(await page.evaluate("window.__refreshCalls"), 3);
      });
    });
  }
});

test("saved delivery method, switches and recipient stay visible without losing other edits", async () => {
  await fixture({}, async page => {
    await page.getByLabel("Unrelated unsaved setting").fill("Keep another form's draft");
    await page.getByText("Email relay", { exact: true }).click();
    await recipient(page).fill("changed@example.invalid");
    await page.getByText("Accept new inquiries", { exact: true }).click();
    await save(page).click();
    await expect(page.getByRole("status")).toHaveText("Inquiry preferences saved.");
    await page.waitForFunction("window.__resets > 0");
    await expect(page.locator('[name="contactDeliveryMethod"][value="email"]')).toBeChecked();
    await expect(page.locator('[name="acceptNewInquiries"]')).not.toBeChecked();
    await expect(recipient(page)).toHaveValue("changed@example.invalid");
    await expect(page.getByLabel("Unrelated unsaved setting")).toHaveValue("Keep another form's draft");
  });
});

test("a failed save preserves the attempted preferences and does not refresh", async () => {
  await fixture({}, async page => {
    await toggleAlerts(page);
    await recipient(page).fill("retry@example.invalid");
    await page.evaluate("window.__fail=true");
    await save(page).click();
    await expect(page.getByRole("alert").first()).toHaveText("Preferences could not be saved.");
    await page.waitForFunction("window.__resets > 0");
    await expect(alerts(page)).not.toBeChecked();
    await expect(recipient(page)).toHaveValue("retry@example.invalid");
    await expect(save(page)).toBeEnabled();
    assert.equal(await page.evaluate("window.__refreshCalls"), 0);
  });
});

test("an unrelated server refresh cannot overwrite unsaved inquiry preferences", async () => {
  await fixture({}, async page => {
    await toggleAlerts(page);
    await recipient(page).fill("draft@example.invalid");
    await page.evaluate("window.__refresh({newMessageEmailEnabled:true,notificationEmail:'other@example.invalid'})");
    await page.waitForFunction("window.__props.notificationEmail === 'other@example.invalid'");
    await expect(alerts(page)).not.toBeChecked();
    await expect(recipient(page)).toHaveValue("draft@example.invalid");
    assert.equal(await page.evaluate("window.__refreshCalls"), 0);
  });
});
