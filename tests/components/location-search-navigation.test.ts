import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, symlinkSync, unlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { chromium, expect, type Browser } from "@playwright/test";

// Actual Next route, Form, location fields and Leaflet. Only the database/Auth/
// quota transports and geocoder/tiles are synthetic. No real app/account access.
const root=fileURLToPath(new URL("../../",import.meta.url));
const toronto="b9870000-0000-4000-8000-000000000001",ottawa="b9870000-0000-4000-8000-000000000002";
const category="b9870000-0000-4000-8100-000000000001";
const selected={address:"1 Fixture Street, Toronto, Ontario",latitude:43.65,longitude:-79.38,
 provinceCode:"ON",provinceName:"Ontario",regionId:toronto,regionName:"Toronto test area"};
const pixel=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6f1sAAAAASUVORK5CYII=","base64");
let fixture="",origin="",server:ChildProcess|undefined,browser:Browser|undefined,output="";
function put(path:string,text:string){const dest=join(fixture,path);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,text);}
function copy(path:string){const dest=join(fixture,path);mkdirSync(dirname(dest),{recursive:true});copyFileSync(join(root,path),dest);}
async function port(){
 const socket=createServer();await new Promise<void>((done,reject)=>{socket.once("error",reject);socket.listen(0,"127.0.0.1",done)});
 const address=socket.address();assert.ok(address&&typeof address!=="string");
 await new Promise<void>(done=>socket.close(()=>done()));return address.port;
}
before(async()=>{
 fixture=mkdtempSync(join(tmpdir(),"myrealhub-location-navigation-"));
 symlinkSync(join(root,"node_modules"),join(fixture,"node_modules"),"junction");
 put("package.json",JSON.stringify({name:"myrealhub-offline-location-fixture",private:true}));
 put("tsconfig.json",JSON.stringify({compilerOptions:{target:"ES2017",lib:["dom","esnext"],allowJs:true,skipLibCheck:true,
  esModuleInterop:true,module:"esnext",moduleResolution:"bundler",jsx:"preserve",paths:{"@/*":["./*"]}},
  include:["**/*.ts","**/*.tsx"],exclude:["node_modules"]}));
 put("next.config.mjs",`export default {devIndicators:false,async headers(){return [
  {source:'/login',headers:[{key:'Referrer-Policy',value:'no-referrer'}]},
  {source:'/search',headers:[{key:'Referrer-Policy',value:'strict-origin-when-cross-origin'}]}
 ]}};`);
 put("app/layout.tsx",`import "leaflet/dist/leaflet.css";import "./fixture.css";
 export default function Layout({children}: {children:React.ReactNode}){return <html><body>{children}</body></html>}`);
 put("app/fixture.css",".myrealhub-location-map{height:280px}.hidden{display:none}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}");
 for(const path of ["app/search/page.tsx","components/providers/listing-review-notice.tsx",
  "components/providers/provider-location-search-fields.tsx",
  "components/providers/location-picker-map.tsx","lib/location/types.ts","lib/service-regions.ts",
  "lib/seo.ts","lib/public-information.ts","components/layout/navigation-link.tsx"])copy(path);
 put("app/login/page.tsx",`import {NavigationLink} from '@/components/layout/navigation-link';
 export default function Login(){return <><h1>Offline login fixture</h1>
 <NavigationLink href='/search?q=fixture-private-map-keyword'>Search</NavigationLink></>}`);
 put("lib/auth/roles.js","export const canJoinAsProvider=()=>false;");
 put("lib/auth/session.js","export const getCurrentProfile=async()=>null;");
 put("lib/saved-providers.js","export const getSavedProviderIds=async()=>new Set();");
 put("components/providers/save-provider-button.js","export const SaveProviderButton=()=>null;");
 put("lib/abuse/location.js","export class LocationAdmissionError extends Error{};export async function admitLocationSearch(){}");
 put("lib/supabase/server.js",`
 const rows={categories:[{id:'${category}',name:'Inspector',slug:'inspector'}],languages:[],specialties:[],
 service_regions:[{id:'${toronto}',name:'Toronto test area',slug:'toronto',province_code:'ON'},
  {id:'${ottawa}',name:'Ottawa test area',slug:'ottawa',province_code:'ON'}],
 canadian_subdivisions:[{code:'ON',name:'Ontario',kind:'province'}]};
 function query(table){let builder;builder=new Proxy({}, {get(_,key){if(key==='then')return done=>done({data:rows[table]??[],error:null});return()=>builder}});return builder}
 export async function getServerSupabaseClient(){return {from:query,rpc:async()=>({data:[],error:null})}}`);
 const selectedPort=await port();origin="http://127.0.0.1:"+selectedPort;
 const env:NodeJS.ProcessEnv={NODE_ENV:"development",NEXT_TELEMETRY_DISABLED:"1"};
 for(const key of ["PATH","SystemRoot","WINDIR","TEMP","TMP","USERPROFILE","APPDATA","LOCALAPPDATA"])
  if(process.env[key])env[key]=process.env[key];
 server=spawn(process.execPath,[join(root,"node_modules/next/dist/bin/next"),"dev","--webpack","--hostname","127.0.0.1","--port",String(selectedPort)],
  {cwd:fixture,env,stdio:["ignore","pipe","pipe"],windowsHide:true});
 const ready=await new Promise<void>((done,reject)=>{
  const timeout=setTimeout(()=>reject(Error("Isolated Next fixture did not start: "+output)),45000);
  const receive=(value:Buffer)=>{output=(output+value.toString()).slice(-6000);if(/Ready in/.test(output)){clearTimeout(timeout);done()}};
  server!.stdout?.on("data",receive);server!.stderr?.on("data",receive);
  server!.once("error",error=>{clearTimeout(timeout);reject(error)});
  server!.once("exit",code=>{clearTimeout(timeout);reject(Error("Next fixture exited "+code+": "+output))});
 });void ready;
 browser=await chromium.launch({headless:true});
});

// Reproduce login -> Search without replacing the original no-referrer document.
// All cross-origin images are intercepted; no map-service traffic or real account.
for(const channel of ["chromium",...(process.env.MYREALHUB_TEST_EDGE==="1"?["edge"]:[])]){
 test(`Map tiles send only the site origin after private-page client navigation (${channel})`,{timeout:90000},async()=>{
  assert.ok(browser);
  const target=channel==="edge"?await chromium.launch({channel:"msedge",headless:true}):browser;
  const page=await target.newPage();const tileReferrers:string[]=[],probeReferrers:string[]=[],external:string[]=[];
  const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",async route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin){await route.continue();return}
   if(url.hostname==="tile.openstreetmap.org"||url.hostname==="privacy-probe.invalid"){
    const headers=await route.request().allHeaders();
    (url.hostname==="tile.openstreetmap.org"?tileReferrers:probeReferrers).push(headers.referer??"");
    await route.fulfill({contentType:"image/png",body:pixel});return;
   }
   external.push(url.origin);await route.abort();
  });
  try{
   const response=await page.goto(origin+"/login?token_hash=fixture-private-token");
   assert.equal(response?.headers()["referrer-policy"],"no-referrer");
   await page.evaluate("window.__mapPrivacyNavigation='same-document'");
   await page.getByRole("link",{name:"Search",exact:true}).click();
   await expect(page).toHaveURL(origin+"/search?q=fixture-private-map-keyword");
   await expect(page.getByRole("button",{name:"Zoom map in"})).toBeEnabled({timeout:30000});
   await expect(page.locator(".leaflet-tile-loaded").first()).toBeVisible();
   assert.equal(await page.evaluate("window.__mapPrivacyNavigation"),"same-document");
   assert.ok(tileReferrers.length>0,"The actual Leaflet layer must request tiles");
   assert.deepEqual([...new Set(tileReferrers)],[origin+"/"],"Tiles identify the site without page/query data");
   await page.evaluate(()=>new Promise<void>((done,reject)=>{
    const image=new Image();image.onload=()=>done();image.onerror=()=>reject(Error("Offline probe failed"));
    image.src="https://privacy-probe.invalid/image.png";
   }));
   assert.deepEqual(probeReferrers,[""],"The original document still suppresses referrers for ordinary resources");
   assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  }finally{await page.close();if(channel==="edge")await target.close()}
 });
}
after(async()=>{
 await browser?.close();
 if(server?.pid&&server.exitCode===null){
  if(process.platform==="win32"){
   try{execFileSync("taskkill",["/PID",String(server.pid),"/T","/F"],{stdio:"ignore",windowsHide:true})}catch{/* Already stopped. */}
  }else{server.kill("SIGTERM");await new Promise<void>(done=>{server!.once("exit",()=>done());setTimeout(done,5000)})}
 }
 if(fixture){
  // Delete only the explicitly created temporary fixture. Unlink the dependency
  // junction first so recursive cleanup cannot traverse workspace dependencies.
  assert.equal(dirname(resolve(fixture)),resolve(tmpdir()));
  assert.ok(basename(fixture).startsWith("myrealhub-location-navigation-"));
  unlinkSync(join(fixture,"node_modules"));
  rmSync(fixture,{recursive:true,force:true,maxRetries:10,retryDelay:100});
 }
});
test("Search providers retains the address/pin across real Next navigation, preserves privacy and clears it for another area", {timeout:90000},async()=>{
 assert.ok(browser);const page=await browser.newPage();let geocoderCalls=0;
 const external:string[]=[],errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin){
   if(url.pathname==="/api/location/resolve"){
    geocoderCalls++;await route.fulfill({json:{suggestions:[selected],rejectedOutsideSupportedArea:false}});return;
   }await route.continue();return;
  }
  if(url.hostname==="tile.openstreetmap.org"){await route.fulfill({contentType:"image/png",body:pixel});return}
  external.push(url.origin);await route.abort();
 });
 try{
  await page.goto(origin+"/search");
  await expect(page.getByRole("button",{name:"Zoom map in"})).toBeEnabled({timeout:30000});
  const credits=page.locator(".leaflet-control-attribution");
  await expect(credits.getByRole("link",{name:"Geoapify",exact:true})).toBeVisible();
  await expect(credits.getByRole("link",{name:"OpenStreetMap",exact:true})).toBeVisible();
  await expect(credits.getByRole("link",{name:"Leaflet",exact:true})).toHaveCount(0);
  await expect(credits.locator(".leaflet-attribution-flag")).toHaveCount(0);
  await expect(page.getByText(/Address search powered by/)).toHaveCount(0);
  const address=page.getByRole("combobox",{name:"Address or postal code"});
  await address.fill("Fixture Toronto");
  await page.getByRole("option").getByRole("button",{name:selected.address}).click();
  await expect(address).toHaveValue(selected.address);
  await expect(page.locator(".myrealhub-map-pin-container")).toHaveCount(1);
  await page.evaluate("window.__locationNavigation='same-document'");
  await page.getByRole("button",{name:"Search providers",exact:true}).first().click();
  await expect(page).toHaveURL(new RegExp("region="+toronto));
  await expect(page.getByRole("link",{name:"Clear filters",exact:true}).first()).toBeVisible();
  await expect(address).toHaveValue(selected.address);
  await expect(page.locator(".myrealhub-map-pin-container")).toHaveCount(1);
  assert.equal(await page.evaluate("window.__locationNavigation"),"same-document");
  await page.getByRole("combobox",{name:"Profession",exact:true}).selectOption(category);
  await page.getByRole("button",{name:"Search providers",exact:true}).last().click();
  await expect(page).toHaveURL(new RegExp("category="+category));
  await expect(address).toHaveValue(selected.address);assert.equal(geocoderCalls,1);
  for(const key of ["address","latitude","longitude","lat","lon"])assert.equal(new URL(page.url()).searchParams.has(key),false);
  assert.equal(await page.evaluate("(JSON.stringify({...sessionStorage})+JSON.stringify({...localStorage})).includes('1 Fixture Street')"),false);
  await page.getByRole("combobox",{name:"Region",exact:true}).selectOption(ottawa);
  await page.getByRole("button",{name:"Search providers",exact:true}).last().click();
  await expect(page).toHaveURL(new RegExp("region="+ottawa));
  await expect(address).toHaveValue("");await expect(page.locator(".myrealhub-map-pin-container")).toHaveCount(0);
  assert.equal(await address.evaluate((input:HTMLInputElement)=>input.checkValidity()),true);
  await page.getByRole("link",{name:"Clear filters",exact:true}).first().click();
  await expect(page).toHaveURL(origin+"/search");await expect(address).toHaveValue("");
  assert.equal(geocoderCalls,1);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 }catch(error){throw new Error(String(error)+"\nIsolated Next output:\n"+output,{cause:error})}
 finally{await page.close()}
});
