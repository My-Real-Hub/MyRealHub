import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, expect, type Browser, type Page } from "@playwright/test";

// Offline React fixtures only; no website, accounts, external URLs or mail.
const root = fileURLToPath(new URL("../../", import.meta.url));
const source = [
  "import React,{useState,startTransition} from 'react';import {createRoot} from 'react-dom/client';",
  "import {InquiryEmailRecoveryForm,InquiryEmailDispatchControls} from '@/components/dashboard/inquiry-email-controls';",
  "const initial={administratorId:'b2000000-0000-4000-8000-000000000091',requestId:'b2000000-0000-4000-8000-000000000001',jobId:'b2000000-0000-4000-8100-000000000001',revision:'2',updatedAt:'2026-12-04T12:00:00Z',operationId:'b2000000-0000-4000-8200-000000000001',needsConfirmation:false};",
  "function Fixture({options}){const[props,setProps]=useState({...initial,...options});window.__refresh=next=>startTransition(()=>setProps(current=>({...current,...next})));return options.dispatch?<InquiryEmailDispatchControls {...props} enabled={props.enabled}/>:<InquiryEmailRecoveryForm {...props}/>;}",
  "window.__act=async(previous,data)=>{window.__submissions.push(Object.fromEntries(data.entries()));if(window.__hold)await new Promise(resolve=>window.__release=resolve);return window.__result||{status:'success',message:'Queued for the original inquiry.'};};",
  "window.__routerRefresh=()=>{window.__refreshCalls++;if(window.__saved)window.__refresh(window.__saved);};window.__mount=options=>{window.__submissions=[];window.__refreshCalls=0;createRoot(document.getElementById('root')).render(<Fixture options={options}/>);};",
].join("\n");
let browser: Browser | undefined, bundle = "";
before(async () => {
  const compiled = await build({
    stdin: { contents: source, loader: "tsx", resolveDir: root }, bundle: true, write: false,
    format: "iife", platform: "browser", jsx: "automatic", tsconfig: root + "tsconfig.json",
    define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{name: "offline-operations",setup(builder) {
      builder.onResolve({filter:/^@\/app\/admin\/dashboard\/email\/actions$/},()=>({path:"actions",namespace:"fixture"}));
      builder.onResolve({filter:/^next\/navigation$/},()=>({path:"router",namespace:"fixture"}));
      builder.onLoad({filter:/.*/,namespace:"fixture"},args=>({loader:"js",contents:args.path==="actions"
        ? "export const recoverInquiryEmail=(...args)=>window.__act(...args);export const pauseInquiryEmailDispatch=(...args)=>window.__act(...args);export const resumeInquiryEmailDispatch=(...args)=>window.__act(...args);"
        : "const router={refresh:()=>window.__routerRefresh()};export const useRouter=()=>router;"}));
    }}],
  });
  bundle = compiled.outputFiles[0].text;
  browser = await chromium.launch({headless:true});
});
after(async()=>{await browser?.close();});
async function fixture(options: Record<string, unknown>, run: (page:Page)=>Promise<void>) {
  assert.ok(browser);
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  const requests: string[]=[];page.on("request",request=>requests.push(request.url()));
  await page.route("**/*",route=>route.abort());
  try {
    await page.setContent("<!doctype html><html><body><div id='root'></div></body></html>");
    await page.addScriptTag({content:bundle});
    await page.evaluate("window.__mount("+JSON.stringify(options)+")");
    await expect(page.getByRole("button").first()).toBeVisible();
    await run(page);
    assert.equal(page.url(),"about:blank");assert.deepEqual(requests,[]);
  } finally {await page.close();}
}
const queue = (page:Page)=>page.getByRole("button",{name:"Queue notification again",exact:true});
test("uncertain and legacy outcomes require explicit unchecked confirmation", async()=>{
  await fixture({needsConfirmation:true,jobId:null,revision:null},async page=>{
    await expect(queue(page)).toBeDisabled();
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    await page.getByRole("checkbox").check();await expect(queue(page)).toBeEnabled();
    await queue(page).click();
    await expect(page.getByRole("status")).toBeVisible();
    assert.equal(await page.evaluate("window.__submissions[0].confirmedNotDelivered"),"on");
    await expect(page.getByRole("button",{name:"Queued",exact:true})).toBeDisabled();
    await expect(page.getByRole("checkbox")).toBeChecked();
    await page.waitForFunction("window.__refreshCalls===1");
  });
});
test("pending and successful recovery immediately prevent repeated clicks",async()=>{
  await fixture({},async page=>{
    await page.evaluate("window.__hold=true");
    await queue(page).click();
    await expect(page.getByRole("button",{name:"Queuing…"})).toBeDisabled();
    assert.equal(await page.evaluate("window.__submissions.length"),1);
    await page.evaluate("window.__release()");
    await expect(page.getByRole("button",{name:"Queued",exact:true})).toBeDisabled();
    await page.waitForFunction("window.__refreshCalls===1");
  });
});
test("stale error takes focus and requires a refreshed review without clearing checkbox",async()=>{
  await fixture({needsConfirmation:true},async page=>{
    await page.evaluate("window.__result={status:'error',message:'This delivery changed. Refresh and review.',refreshRequired:true}");
    await page.getByRole("checkbox").check();await queue(page).click();
    await expect(page.getByRole("alert")).toBeFocused();await expect(queue(page)).toBeDisabled();
    await expect(page.getByRole("checkbox")).toBeChecked();
    assert.equal(await page.evaluate("window.__refreshCalls"),0);
    await page.getByRole("button",{name:"Refresh status"}).click();
    assert.equal(await page.evaluate("window.__refreshCalls"),1);
  });
});
test("retryable review error and same-row server refresh keep original operation key",async()=>{
  await fixture({needsConfirmation:true},async page=>{
    await page.evaluate("window.__result={status:'error',message:'Please confirm your review.'}");
    await page.getByRole("checkbox").check();await queue(page).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await page.evaluate("window.__refresh({operationId:'b2000000-0000-4000-8200-000000000099'})");
    await expect(queue(page)).toBeEnabled();await expect(page.getByRole("checkbox")).toBeChecked();
    await page.evaluate("window.__result={status:'success',message:'Queued.'}");
    await queue(page).click();await expect(page.getByRole("status")).toBeVisible();
    assert.deepEqual(await page.evaluate("window.__submissions.map(item=>item.operationId)"),[
      "b2000000-0000-4000-8200-000000000001","b2000000-0000-4000-8200-000000000001",
    ]);
  });
});
test("paused controls require an explicit Resume click; opening and refreshing do not restart delivery",async()=>{
  await fixture({dispatch:true,enabled:false},async page=>{
    await expect(page.getByRole("button",{name:"Resume scheduled delivery"})).toBeEnabled();
    await expect(page.getByRole("button",{name:"Pause scheduled delivery",exact:true})).toHaveCount(0);
    await expect(page.getByText(/Delivery stays paused until resumed/)).toBeVisible();
    await page.getByRole("button",{name:"Refresh status"}).click();
    assert.equal(await page.evaluate("window.__refreshCalls"),1);
    assert.deepEqual(await page.evaluate("window.__submissions"),[]);
  });
});

test("resume disables immediately while pending and after success until refreshed server state arrives",async()=>{
  await fixture({dispatch:true,enabled:false},async page=>{
    await page.evaluate("window.__hold=true");
    await page.getByRole("button",{name:"Resume scheduled delivery"}).click();
    await expect(page.getByRole("button",{name:"Resuming…"})).toBeDisabled();
    assert.equal(await page.evaluate("window.__submissions.length"),1);
    assert.equal(await page.evaluate("window.__submissions[0].expectedRevision"),"2");
    await page.evaluate("window.__release()");
    await expect(page.getByRole("button",{name:"Resumed",exact:true})).toBeDisabled();
    await page.waitForFunction("window.__refreshCalls===1");
    await page.evaluate("window.__refresh({enabled:true,revision:'3'})");
    await expect(page.getByRole("button",{name:"Pause scheduled delivery",exact:true})).toBeEnabled();
    await expect(page.getByRole("button",{name:"Resume scheduled delivery",exact:true})).toHaveCount(0);
    assert.equal(await page.evaluate("window.__submissions.length"),1);
  });
});

test("pause and resume switch controls automatically when saved server props refresh",async()=>{
  await fixture({dispatch:true,enabled:true},async page=>{
    await page.evaluate("window.__saved={enabled:false,revision:'3'}");
    await page.getByRole("button",{name:"Pause scheduled delivery"}).click();
    await expect(page.getByRole("button",{name:"Resume scheduled delivery"})).toBeEnabled();
    await page.evaluate("window.__saved={enabled:true,revision:'4'}");
    await page.getByRole("button",{name:"Resume scheduled delivery"}).click();
    await expect(page.getByRole("button",{name:"Pause scheduled delivery"})).toBeEnabled();
    assert.deepEqual(await page.evaluate("window.__submissions.map(item=>item.expectedRevision)"),["2","3"]);
    assert.equal(await page.evaluate("window.__refreshCalls"),2);
  });
});

test("stale Resume takes focus, prevents another attempt, and waits for reviewed refresh",async()=>{
  await fixture({dispatch:true,enabled:false},async page=>{
    await page.evaluate("window.__result={status:'error',message:'This delivery changed. Refresh and review.',refreshRequired:true}");
    await page.getByRole("button",{name:"Resume scheduled delivery"}).click();
    await expect(page.getByRole("alert")).toBeFocused();
    await expect(page.getByRole("button",{name:"Resume scheduled delivery"})).toBeDisabled();
    assert.equal(await page.evaluate("window.__refreshCalls"),0);
    await page.evaluate("window.__refresh({enabled:true,revision:'3'})");
    await expect(page.getByRole("button",{name:"Pause scheduled delivery"})).toBeEnabled();
    await expect(page.getByRole("alert")).toHaveCount(0);
    assert.equal(await page.evaluate("window.__submissions.length"),1);
  });
});
test("pause stays disabled after success and submits the current revision",async()=>{
  await fixture({dispatch:true,enabled:true},async page=>{
    await page.getByRole("button",{name:"Pause scheduled delivery"}).click();
    await expect(page.getByRole("button",{name:"Paused",exact:true})).toBeDisabled();
    assert.equal(await page.evaluate("window.__submissions[0].expectedRevision"),"2");
    await page.waitForFunction("window.__refreshCalls===1");
  });
});
