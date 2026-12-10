import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium, expect, type Browser, type Page } from "@playwright/test";

// Real React form on about:blank. All network is blocked; no website/account access.
const root=fileURLToPath(new URL("../../",import.meta.url));
const fixture=String.raw`
import React from 'react';import {createRoot} from 'react-dom/client';
import {FeedbackForm} from '@/components/feedback/feedback-form';
import {FeedbackLink} from '@/components/feedback/feedback-link';
window.__calls=[];window.__uploads=[];window.__sequence=0;const values=new Map();
Object.defineProperty(window,'sessionStorage',{value:{getItem:key=>{if(window.__blocked)throw Error('blocked');return values.get(key)??null;},
setItem:(key,value)=>{if(window.__blocked||(window.__failFinish&&values.has(key)))throw Error('blocked');values.set(key,value);}},configurable:true});
Object.defineProperty(crypto,'randomUUID',{value:()=>('b9300000-0000-4000-8000-'+String(++window.__sequence).padStart(12,'0')),configurable:true});
Object.defineProperty(crypto,'subtle',{value:{digest:async(_,bytes)=>{let n=0;for(const b of bytes)n=(n*31+b)>>>0;return new Uint8Array(32).fill(n%256).buffer;}},configurable:true});
window.__submit=async(previous,data)=>{
window.__calls.push(Object.fromEntries(data));
if(window.__hold)await new Promise(resolve=>window.__release=resolve);
if(window.__mode==='unknown')return {status:'error',message:'Retry the same feedback to safely check it.',fieldErrors:{},writeOutcome:'unknown'};
if(window.__mode==='limited')return {status:'error',message:'You have made several feedback submissions. Try again in 10 minutes.',fieldErrors:{},writeOutcome:'not_saved'};
return {status:'success',message:'Thanks, your feedback was saved.',fieldErrors:{},writeOutcome:'saved',feedbackId:'b9300000-0000-4000-8200-000000000001'};
};
window.__recover=async()=>window.__recovered?'saved':'not_found';
window.__upload=async(file,account,purpose)=>{window.__uploads.push({account,purpose});
return window.__uploadFails?{status:'error',message:'Try again in 10 minutes.'}:{status:'success',path:account+'/_r7/b9300000-0000-4000-8100-000000000001.png',publicUrl:''};};
Object.defineProperty(document,'referrer',{value:'https://myrealhub.ca/settings',configurable:true});
createRoot(document.getElementById('root')).render(<><FeedbackLink/><FeedbackForm accountId="b9300000-0000-4000-8000-000000000001" reporterLabel="Fixture account"/></>);
`;
let browser:Browser|undefined,bundle="";
before(async()=>{
 const result=await build({stdin:{contents:fixture,loader:"tsx",resolveDir:root},bundle:true,write:false,format:"iife",platform:"browser",
 jsx:"automatic",tsconfig:root+"tsconfig.json",define:{"process.env.NODE_ENV":'"development"'},
 plugins:[{name:"offline-feedback",setup(builder){
  builder.onResolve({filter:/^@\/app\/feedback\/actions$/},()=>({path:"actions",namespace:"fixture"}));
  builder.onResolve({filter:/^@\/lib\/uploads\/client$/},()=>({path:"uploads",namespace:"fixture"}));
  builder.onResolve({filter:/^next\/link$/},()=>({path:"link",namespace:"fixture"}));
  builder.onLoad({filter:/.*/,namespace:"fixture"},args=>({loader:"js",resolveDir:root,contents:args.path==="link"?
   "import React from 'react';export default function Link(props){return React.createElement('a',props,props.children);}":args.path==="actions"?
   "export const submitPlatformFeedback=(...args)=>window.__submit(...args);export const recoverPlatformFeedback=(...args)=>window.__recover(...args);":
   "export const uploadControlledImage=(...args)=>window.__upload(...args);"}));
 }}]});bundle=result.outputFiles[0].text;browser=await chromium.launch({headless:true});
});
after(async()=>{await browser?.close();});
async function run(work:(page:Page)=>Promise<void>){
 assert.ok(browser);const page=await browser.newPage();const requests:string[]=[];
 page.on("request",request=>requests.push(request.url()));await page.route("**/*",route=>route.abort());
 try{await page.setContent("<!doctype html><html><body><div id='root'></div></body></html>");await page.addScriptTag({content:bundle});
 await page.getByLabel("Title",{exact:true}).fill("Private report");await page.getByLabel("Description",{exact:true}).fill("Keep these details");
 await work(page);assert.equal(page.url(),"about:blank");assert.deepEqual(requests,[]);
 }finally{await page.close();}
}
const send=(page:Page)=>page.getByRole("button",{name:"Send feedback",exact:true});
test("page URL starts empty, stays optional and navigation omits the referring page",async()=>{await run(async page=>{
 const url=page.getByLabel("Page URL (optional)",{exact:true});
 await expect(url).toHaveValue("");await expect(send(page)).toBeEnabled();
 await expect(page.getByRole("link",{name:"Feedback",exact:true})).toHaveAttribute("href","/feedback");
 await send(page).click();await expect(page.getByRole("status").filter({hasText:"Thanks"})).toBeVisible();
 const calls=await page.evaluate("window.__calls") as {currentPageUrl:string}[];assert.equal(calls[0].currentPageUrl,"");
});});
test("an external page URL is blocked without losing the draft and can be corrected",async()=>{await run(async page=>{
 const url=page.getByLabel("Page URL (optional)",{exact:true});
 await url.fill("https://myrealhub.ca.outside.test/search");await send(page).click();
 await expect(url).toBeFocused();assert.equal(await page.evaluate("window.__calls.length"),0);
 await expect(page.getByLabel("Description",{exact:true})).toHaveValue("Keep these details");
 await url.fill("https://myrealhub.ca/search?q=home");await send(page).click();
 await expect(page.getByRole("status").filter({hasText:"Thanks"})).toBeVisible();
 await expect(url).toHaveValue("");
});});
test("feedback quota warning receives focus and preserves both draft fields",async()=>{await run(async page=>{
 await page.evaluate("window.__mode='limited'");await send(page).click();
 const error=page.getByRole("alert").filter({hasText:"feedback submissions"});await expect(error).toBeFocused();
 await expect(page.getByLabel("Title",{exact:true})).toHaveValue("Private report");
 await expect(page.getByLabel("Description",{exact:true})).toHaveValue("Keep these details");
 await page.evaluate("window.__mode='saved'");await page.getByLabel("Title",{exact:true}).fill("Corrected report");await send(page).click();
 await expect(page.getByRole("status").filter({hasText:"Thanks"})).toBeVisible();
 const calls=await page.evaluate("window.__calls") as {operationId:string}[];assert.notEqual(calls[0].operationId,calls[1].operationId);
});});
test("uncertain feedback retries reuse the operation and preserve controlled title after form reset",async()=>{await run(async page=>{
 await page.evaluate("window.__mode='unknown'");await send(page).click();
 await expect(page.getByRole("alert").filter({hasText:"Retry the same"})).toBeVisible();
 await expect(page.getByLabel("Title",{exact:true})).toHaveValue("Private report");
 await page.evaluate("window.__mode='saved'");await send(page).click();
 await expect(page.getByRole("status").filter({hasText:"Thanks"})).toBeVisible();
 const calls=await page.evaluate("window.__calls") as {operationId:string}[];assert.equal(calls.length,2);assert.equal(calls[0].operationId,calls[1].operationId);
 await expect(page.getByLabel("Title",{exact:true})).toHaveValue("");
 await expect(page.getByLabel("Description",{exact:true})).toHaveValue("");
});});
test("changed uncertain reports require receipt recovery before a new operation",async()=>{await run(async page=>{
 await page.evaluate("window.__mode='unknown'");await send(page).click();await expect(page.getByRole("alert").filter({hasText:"Retry the same"})).toBeVisible();
 await page.getByLabel("Description",{exact:true}).fill("Changed report");await send(page).click();
 await expect(page.getByRole("alert").filter({hasText:"earlier result"})).toBeVisible();
 assert.equal(await page.evaluate("window.__calls.length"),1);
 await page.evaluate("window.__recovered=true;window.__mode='saved'");await send(page).click();
 await expect(page.getByRole("status").filter({hasText:"earlier feedback was saved"})).toBeVisible();
 await expect(page.getByLabel("Description",{exact:true})).toHaveValue("Changed report");
 assert.equal(await page.evaluate("window.__calls.length"),1);await send(page).click();
 await expect(page.getByRole("status").filter({hasText:"Thanks"})).toBeVisible();
 const calls=await page.evaluate("window.__calls") as {operationId:string}[];assert.equal(calls.length,2);assert.notEqual(calls[0].operationId,calls[1].operationId);
});});
test("confirmed feedback clears every draft field and exposes a link to the saved report",async()=>{await run(async page=>{
 await page.getByLabel("Suggestion",{exact:false}).check();
 await page.getByLabel("Page URL (optional)",{exact:true}).fill("https://myrealhub.ca/search");
 await page.locator('input[type="file"]').setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:Buffer.from([1,2,3])});
 await expect(page.locator('[name="screenshotPath"]')).toHaveValue(/\/_r7\//);
 await send(page).click();
 const success=page.getByRole("status").filter({hasText:"Thanks"});await expect(success).toBeFocused();
 await expect(page.getByLabel("Title",{exact:true})).toHaveValue("");
 await expect(page.getByLabel("Description",{exact:true})).toHaveValue("");
 await expect(page.getByLabel("Page URL (optional)",{exact:true})).toHaveValue("");
 await expect(page.locator('[name="screenshotPath"]')).toHaveValue("");
 await expect(page.locator('input[type="file"]')).toHaveValue("");
 await expect(page.getByRole("radio",{name:/Bug report/})).toBeChecked();
 await expect(page.getByRole("link",{name:"View sent feedback"})).toHaveAttribute("href","/feedback/history/b9300000-0000-4000-8200-000000000001");
 await send(page).click();assert.equal(await page.evaluate("window.__calls.length"),1);
 await page.getByLabel("Title",{exact:true}).fill("New draft");await expect(success).toHaveCount(0);
});});
test("screenshot upload quotas retain the report and successful uploads use private screenshot purpose",async()=>{await run(async page=>{
 await page.evaluate("window.__uploadFails=true");await page.locator('input[type="file"]').setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:Buffer.from([1,2,3])});
 await expect(page.getByRole("alert").filter({hasText:"10 minutes"})).toBeVisible();
 await expect(page.getByLabel("Title",{exact:true})).toHaveValue("Private report");await expect(page.locator('[name="screenshotPath"]')).toHaveValue("");
 await page.evaluate("window.__uploadFails=false");await page.locator('input[type="file"]').setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:Buffer.from([1,2,3])});
 await expect(page.locator('[name="screenshotPath"]')).toHaveValue(/\/_r7\//);
 const previousPath=await page.locator('[name="screenshotPath"]').inputValue();
 await page.evaluate("window.__uploadFails=true");await page.locator('input[type="file"]').setInputFiles({name:"replacement.png",mimeType:"image/png",buffer:Buffer.from([4,5,6])});
 await expect(page.getByRole("alert").filter({hasText:"10 minutes"})).toBeVisible();
 await expect(page.locator('[name="screenshotPath"]')).toHaveValue(previousPath);
 const uploads=await page.evaluate("window.__uploads") as {purpose:string}[];assert.ok(uploads.every((row:{purpose:string})=>row.purpose==="feedback_screenshot"));
});});
test("blocked tab storage fails before sending feedback and retains the draft",async()=>{await run(async page=>{
 await page.evaluate("window.__blocked=true");await send(page).click();
 await expect(page.getByRole("alert").filter({hasText:"safely confirmed"})).toBeVisible();
 assert.equal(await page.evaluate("window.__calls.length"),0);await expect(page.getByLabel("Title",{exact:true})).toHaveValue("Private report");
});});
test("a confirmed feedback result stays successful if the final tab-storage write fails",async()=>{await run(async page=>{
 await page.evaluate("window.__failFinish=true");await send(page).click();
 await expect(page.getByRole("status").filter({hasText:"Thanks"})).toBeVisible();
 assert.equal(await page.evaluate("window.__calls.length"),1);
});});
test("pending feedback disables repeated submission and screenshot selection",async()=>{await run(async page=>{
 await page.evaluate("window.__hold=true");await send(page).click();
 await expect(page.getByRole("button",{name:"Sending..."})).toBeDisabled();await expect(page.locator('input[type="file"]')).toBeDisabled();
 await expect(page.getByLabel("Page URL (optional)",{exact:true})).toBeDisabled();
 await page.evaluate("window.__release()");await expect(page.getByRole("status").filter({hasText:"Thanks"})).toBeVisible();
 assert.equal(await page.evaluate("window.__calls.length"),1);
});});

