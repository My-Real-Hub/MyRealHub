import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, symlinkSync, unlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { chromium, expect, type Browser, type Page, type Route } from "@playwright/test";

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
 import {NavigationLink} from '@/components/layout/navigation-link';
 export default function Layout({children}: {children:React.ReactNode}){return <html lang="en"><body>
 <NavigationLink href='/login'>Leave map fixture</NavigationLink>{children}</body></html>}`);
 put("app/fixture.css",".myrealhub-location-map{height:280px}.hidden{display:none}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}");
 for(const path of ["app/search/page.tsx","components/providers/listing-review-notice.tsx",
  "components/providers/provider-location-search-fields.tsx",
  "components/providers/location-picker-map.tsx","lib/location/types.ts","lib/service-regions.ts",
  "lib/seo.ts","lib/public-information.ts","components/layout/navigation-link.tsx"])copy(path);
 put("app/login/page.tsx",`'use client';import {useEffect} from 'react';
 import {NavigationLink} from '@/components/layout/navigation-link';
 export default function Login(){useEffect(()=>{
  document.documentElement.dataset.fixtureNavigationReady='true';
  return()=>{delete document.documentElement.dataset.fixtureNavigationReady};
 },[]);return <><h1>Offline login fixture</h1>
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
  const pendingLoginScripts:Route[]=[];let holdLoginScripts=true;
  const errors:string[]=[];page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",async route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin){
    if(holdLoginScripts&&url.pathname.endsWith("/app/login/page.js")){
     pendingLoginScripts.push(route);return;
    }
    await route.continue();return;
   }
   if(url.hostname==="tile.openstreetmap.org"||url.hostname==="privacy-probe.invalid"){
    const headers=await route.request().allHeaders();
    (url.hostname==="tile.openstreetmap.org"?tileReferrers:probeReferrers).push(headers.referer??"");
    await route.fulfill({contentType:"image/png",body:pixel});return;
   }
   external.push(url.origin);await route.abort();
  });
  try{
   const response=await page.goto(origin+"/login?token_hash=fixture-private-token",{waitUntil:"domcontentloaded"});
   assert.equal(response?.headers()["referrer-policy"],"no-referrer");
   // A visible SSR link can still perform a native document navigation. Hold
   // its client chunk, then await an explicit hydration signal before testing
   // the client transition. Keep the same-document/privacy assertions below.
   await expect(page.getByRole("link",{name:"Search",exact:true})).toBeVisible();
   await expect.poll(()=>pendingLoginScripts.length).toBeGreaterThan(0);
   await expect(page.locator("html")).not.toHaveAttribute("data-fixture-navigation-ready","true");
   holdLoginScripts=false;
   await Promise.all(pendingLoginScripts.splice(0).map(route=>route.continue()));
   await expect(page.locator("html")).toHaveAttribute("data-fixture-navigation-ready","true",{timeout:30000});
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
  }finally{
   await Promise.allSettled(pendingLoginScripts.map(route=>route.abort()));
   await page.close();if(channel==="edge")await target.close();
  }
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

type TileScenario = "blocked" | "healthy" | "stalled" | "partial" | "network-error"
 | "invalid-image" | "partial-stalled" | "module-blocked" | "module-stalled";
type MapScenarioState = {
 mode:TileScenario;tiles:number;geocodes:number;modules:number;geocoderUnavailable:boolean;
 requests:string[];heldTiles:Route[];heldModules:Route[];
};
async function withTileScenario(initial:TileScenario,run:(page:Page,state:MapScenarioState)=>Promise<void>){
 assert.ok(browser);const page=await browser.newPage();
 const state:MapScenarioState={mode:initial,tiles:0,geocodes:0,modules:0,geocoderUnavailable:false,
  requests:[],heldTiles:[],heldModules:[]};
 const external:string[]=[],errors:string[]=[];
 page.on("pageerror",error=>errors.push(error.message));
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin){
   if(url.pathname.startsWith("/_next/static/")&&url.pathname.includes("leaflet")&&url.pathname.endsWith(".js")){
    state.modules++;
    if(state.mode==="module-stalled"){state.heldModules.push(route);return}
    if(state.mode==="module-blocked"){await route.abort("connectionreset");return}
   }
   if(url.pathname==="/api/location/resolve"){
    state.geocodes++;
    if(state.geocoderUnavailable){
     await route.fulfill({status:503,json:{error:{code:"GEOCODER_UNAVAILABLE",
      message:"Address search is temporarily unavailable. Please try again."}}});return;
    }
    await route.fulfill({json:route.request().postDataJSON().mode==="reverse"?{location:selected}
     :{suggestions:[selected],rejectedOutsideSupportedArea:false}});return;
   }
   await route.continue();return;
  }
  if(url.hostname==="tile.openstreetmap.org"){
   state.tiles++;state.requests.push(url.href);
   if(state.mode==="stalled"||(state.mode==="partial-stalled"&&state.tiles>1)){
    state.heldTiles.push(route);return;
   }
   if(state.mode==="network-error"){await route.abort("connectionreset");return}
   if(state.mode==="invalid-image"){
    await route.fulfill({contentType:"image/png",body:"Synthetic non-image response"});return;
   }
   if(state.mode==="blocked"||(state.mode==="partial"&&state.tiles===1)){
    await route.fulfill({status:403,contentType:"text/plain",body:"Synthetic tile denial"});return;
   }
   await route.fulfill({contentType:"image/png",body:pixel});return;
  }
  external.push(url.origin);await route.abort();
 });
 try{await run(page,state);assert.deepEqual(external,[]);assert.deepEqual(errors,[])}
 catch(error){throw new Error(String(error)+"\nIsolated Next output:\n"+output,{cause:error})}
 finally{
  await Promise.allSettled([...state.heldTiles,...state.heldModules].map(route=>route.abort()));
  await page.close();
 }
}

test("Failed tiles leave address search usable and manual map recovery preserves the search",{timeout:90000},async()=>{
 await withTileScenario("blocked",async(page,state)=>{
  await page.goto(origin+"/search");
  await expect(page.getByRole("status").filter({hasText:"The map is temporarily unavailable."})).toBeVisible();
  await expect(page.getByRole("button",{name:"Zoom map in"})).toBeDisabled();
  await expect(page.getByRole("link",{name:"OpenStreetMap",exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Geoapify",exact:true})).toBeVisible();
  assert.ok(state.tiles>0);const stoppedAt=state.tiles;
  const address=page.getByRole("combobox",{name:"Address or postal code"});
  const keyword=page.getByRole("searchbox",{name:"Keyword",exact:true});
  await keyword.fill("fixture-outage-search");
  await page.getByRole("button",{name:"Use address search",exact:true}).click();
  await expect(address).toBeFocused();
  await address.fill("Fixture Toronto");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1);
  await address.press("Enter");
  await expect(address).toHaveValue(selected.address);
  await expect(page.getByRole("combobox",{name:"Region",exact:true})).toHaveValue(toronto);
  // Allow the coordinate/view animation to finish; a failed layer must stay off.
  await page.waitForTimeout(800);
  assert.equal(state.tiles,stoppedAt);assert.equal(state.geocodes,1);
  state.mode="healthy";
  await page.getByRole("button",{name:"Retry map",exact:true}).click();
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  await expect(page.getByRole("button",{name:"Zoom map in"})).toBeEnabled();
  await expect(page.locator(".myrealhub-map-pin-container")).toHaveCount(1);
  await expect(page.getByRole("region",{name:"Map for choosing a property location"})).toBeFocused();
  await expect(address).toHaveValue(selected.address);await expect(keyword).toHaveValue("fixture-outage-search");
  await page.getByRole("button",{name:"Search providers",exact:true}).first().click();
  await expect(page).toHaveURL(new RegExp("region="+toronto));
  assert.equal(new URL(page.url()).searchParams.get("q"),"fixture-outage-search");
  await expect(address).toHaveValue(selected.address);
  assert.equal(state.geocodes,1);
 });
});

test("Stalled tiles reach a finite fallback and do not automatically retry",{timeout:90000},async()=>{
 await withTileScenario("stalled",async(page,state)=>{
  await page.clock.install();
  await page.goto(origin+"/search",{waitUntil:"domcontentloaded"});
  await expect(page.getByRole("button",{name:"Zoom map in"})).toBeEnabled({timeout:30000});
  await expect.poll(()=>state.tiles).toBeGreaterThan(0);
  await page.getByRole("region",{name:"Map for choosing a property location"}).focus();
  await page.clock.fastForward(13_000);
  await expect(page.getByRole("status").filter({hasText:"The map is temporarily unavailable."})).toBeVisible();
  await expect(page.getByRole("button",{name:"Use address search",exact:true})).toBeFocused();
  const stoppedAt=state.tiles;
  await page.clock.fastForward(60_000);
  assert.equal(state.tiles,stoppedAt);
  await expect(page.getByRole("button",{name:"Search providers",exact:true}).first()).toBeEnabled();
  await expect(page.getByRole("button",{name:"Retry map",exact:true})).toBeEnabled();
 });
});

test("A failed tile beside successful tiles keeps a usable map and explains partial availability",{timeout:90000},async()=>{
 await withTileScenario("partial",async(page,state)=>{
  await page.goto(origin+"/search");
  await expect(page.getByRole("status").filter({hasText:"Some map tiles could not load."})).toBeVisible();
  await expect(page.locator(".leaflet-tile-loaded").first()).toBeVisible();
  await expect(page.getByRole("button",{name:"Zoom map in"})).toBeEnabled();
  await expect(page.getByRole("region",{name:"Map for choosing a property location"})).toBeVisible();
  await expect(page.getByRole("status").filter({hasText:"The map is temporarily unavailable."})).toHaveCount(0);
  assert.ok(state.tiles>1);assert.equal(state.geocodes,0);
 });
});

for(const mode of ["network-error","invalid-image"] as const){
 test(`${mode} tiles leave manual directory filters usable without geocoding`,{timeout:90000},async()=>{
  await withTileScenario(mode,async(page,state)=>{
   await page.goto(origin+"/search");
   await expect(page.getByRole("status").filter({hasText:"The map is temporarily unavailable."})).toBeVisible();
   await page.getByRole("searchbox",{name:"Keyword",exact:true}).fill("fixture-manual-area");
   await page.getByRole("combobox",{name:"Region",exact:true}).selectOption(ottawa);
   await page.getByRole("combobox",{name:"Profession",exact:true}).selectOption(category);
   const stoppedAt=state.tiles;
   await page.getByRole("button",{name:"Search providers",exact:true}).last().click();
   await expect(page).toHaveURL(new RegExp("region="+ottawa));
   assert.equal(new URL(page.url()).searchParams.get("q"),"fixture-manual-area");
   assert.equal(new URL(page.url()).searchParams.get("category"),category);
   await expect(page.getByRole("status").filter({hasText:"The map is temporarily unavailable."})).toBeVisible();
   assert.equal(state.tiles,stoppedAt);assert.equal(state.geocodes,0);
  });
 });
}

test("A rejected renderer chunk has an address fallback and can recover without reloading the form",{timeout:90000},async()=>{
 await withTileScenario("module-blocked",async(page,state)=>{
  await page.goto(origin+"/search");
  await expect(page.getByRole("status").filter({hasText:"The map is temporarily unavailable."})).toBeVisible();
  assert.ok(state.modules>0);assert.equal(state.tiles,0);
  const address=page.getByRole("combobox",{name:"Address or postal code"});
  await page.getByRole("button",{name:"Use address search",exact:true}).click();
  await address.fill("Fixture Toronto");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1);
  await address.press("Enter");
  await expect(address).toHaveValue(selected.address);
  await page.evaluate("window.__rendererRecovery='same-document'");state.mode="healthy";
  await page.getByRole("button",{name:"Retry map",exact:true}).click();
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  await expect(page.locator(".myrealhub-map-pin-container")).toHaveCount(1);
  await expect(address).toHaveValue(selected.address);
  assert.equal(await page.evaluate("window.__rendererRecovery"),"same-document");
  assert.equal(state.geocodes,1);
 });
});

test("A renderer arriving after its deadline initializes only the current retry",{timeout:90000},async()=>{
 await withTileScenario("module-stalled",async(page,state)=>{
  await page.clock.install();
  await page.goto(origin+"/search",{waitUntil:"domcontentloaded"});
  await expect.poll(()=>state.heldModules.length).toBeGreaterThan(0);
  await page.clock.fastForward(13_000);
  await expect(page.getByRole("status").filter({hasText:"The map is temporarily unavailable."})).toBeVisible();
  assert.equal(state.tiles,0);state.mode="healthy";
  await page.getByRole("button",{name:"Retry map",exact:true}).click();
  const address=page.getByRole("combobox",{name:"Address or postal code"});await address.focus();
  await Promise.all(state.heldModules.splice(0).map(route=>route.continue()));
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  await expect(address).toBeFocused();
  await expect(page.locator(".leaflet-container")).toHaveCount(1);
  await page.clock.fastForward(60_000);
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  assert.equal(state.geocodes,0);
 });
});

test("An outage after a location is selected retains the view, fields and focus through recovery",{timeout:90000},async()=>{
 await withTileScenario("healthy",async(page,state)=>{
  await page.goto(origin+"/search");
  const address=page.getByRole("combobox",{name:"Address or postal code"});
  await address.fill("Fixture Toronto");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1);await address.press("Enter");
  await page.waitForTimeout(800);
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  const keyword=page.getByRole("searchbox",{name:"Keyword",exact:true});await keyword.fill("fixture-later-outage");
  state.mode="stalled";const beforeMove=state.tiles;
  await page.getByRole("button",{name:"Primary area",exact:true}).click();
  await expect.poll(()=>state.tiles).toBeGreaterThan(beforeMove);await address.focus();
  await expect(page.getByRole("status").filter({hasText:"The map is temporarily unavailable."})).toBeVisible({timeout:15000});
  await expect(address).toBeFocused();await expect(address).toHaveValue(selected.address);
  await expect(keyword).toHaveValue("fixture-later-outage");
  state.mode="healthy";const beforeRetry=state.requests.length;
  await page.getByRole("button",{name:"Retry map",exact:true}).click();
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  await page.waitForTimeout(800);
  assert.deepEqual([...new Set(state.requests.slice(beforeRetry).map(url=>new URL(url).pathname.split("/")[1]))],["5"],
   "Retry should retain the user's last view, even when its selected pin is elsewhere");
  await expect(address).toHaveValue(selected.address);await expect(keyword).toHaveValue("fixture-later-outage");
  await expect(page.getByRole("combobox",{name:"Region",exact:true})).toHaveValue(toronto);
  await expect(page.locator(".myrealhub-map-pin-container")).toHaveCount(1);
  const beforeRecenter=state.requests.length;
  await page.getByRole("button",{name:"Recenter",exact:true}).click();
  await expect.poll(()=>state.requests.slice(beforeRecenter).some(url=>new URL(url).pathname.startsWith("/13/"))).toBe(true);
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  assert.equal(state.geocodes,1);
 });
});

test("Partial stalls permit one retry at a time and stale tiles cannot undo recovery",{timeout:90000},async()=>{
 await withTileScenario("partial-stalled",async(page,state)=>{
  await page.clock.install();await page.goto(origin+"/search",{waitUntil:"domcontentloaded"});
  await expect(page.locator(".leaflet-tile-loaded").first()).toBeVisible();
  await expect.poll(()=>state.heldTiles.length).toBeGreaterThan(0);await page.clock.fastForward(13_000);
  await expect(page.getByRole("status").filter({hasText:"Some map tiles could not load."})).toBeVisible();
  const oldTiles=await page.locator(".leaflet-tile").elementHandles();
  state.mode="stalled";await page.getByRole("button",{name:"Retry map",exact:true}).click();
  await expect(page.getByRole("button",{name:"Zoom map in"})).toBeEnabled();
  const retry=page.getByRole("button",{name:"Loading map…",exact:true});
  await expect(retry).toHaveAttribute("aria-disabled","true");
  const activeContainer=await page.locator(".leaflet-container").elementHandle();assert.ok(activeContainer);
  const duringRetry=state.tiles;
  // Keyboard activation must not create another map while this attempt loads.
  await retry.press("Enter");await retry.press("Enter");await page.clock.runFor(500);
  assert.equal(state.tiles,duringRetry);assert.equal(await activeContainer.evaluate(node=>node.isConnected),true);
  await page.clock.fastForward(13_000);
  // A previously decoded successful image may be reused by the browser. The
  // next incomplete batch may therefore be partial rather than entirely blank.
  await expect(page.getByRole("status").filter({hasText:/The map is temporarily unavailable\.|Some map tiles could not load\./})).toBeVisible();
  state.mode="healthy";await page.getByRole("button",{name:"Retry map",exact:true}).click();
  // Browsers can share an unfinished image request across ordinary-URL retries.
  // Let those requests finish successfully, then exercise obsolete DOM events.
  await Promise.allSettled(state.heldTiles.splice(0).map(route=>route.fulfill({contentType:"image/png",body:pixel})));
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  for(const tile of oldTiles)await tile.evaluate(node=>node.dispatchEvent(new Event("error")));
  await page.clock.fastForward(60_000);
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  await expect(page.locator(".leaflet-container")).toHaveCount(1);
  assert.ok(state.requests.every(url=>new URL(url).search===""),"Retry must not add a cache-busting query");
 });
});

test("Leaving a pending map cleans up its timer and handlers before a fresh visit",{timeout:90000},async()=>{
 await withTileScenario("stalled",async(page,state)=>{
  await page.clock.install();await page.goto(origin+"/search",{waitUntil:"domcontentloaded"});
  await expect.poll(()=>state.heldTiles.length).toBeGreaterThan(0);
  await page.evaluate("window.__mapUnmount='same-document'");
  await page.getByRole("link",{name:"Leave map fixture",exact:true}).click();
  await expect(page).toHaveURL(origin+"/login");await expect(page.locator(".leaflet-container")).toHaveCount(0);
  await page.clock.fastForward(60_000);
  await Promise.allSettled(state.heldTiles.splice(0).map(route=>route.fulfill({status:403,body:"Late synthetic denial"})));
  await expect(page.getByRole("heading",{name:"Offline login fixture"})).toBeVisible();
  state.mode="healthy";await page.getByRole("link",{name:"Search",exact:true}).click();
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  await expect(page.locator(".leaflet-container")).toHaveCount(1);await page.clock.fastForward(60_000);
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  assert.equal(await page.evaluate("window.__mapUnmount"),"same-document");assert.equal(state.geocodes,0);
 });
});

test("Simultaneous map and address failures explain both errors and allow a manual region search",{timeout:90000},async()=>{
 await withTileScenario("blocked",async(page,state)=>{
  state.geocoderUnavailable=true;await page.goto(origin+"/search");
  await expect(page.getByRole("status").filter({hasText:"The map is temporarily unavailable."})).toBeVisible();
  const address=page.getByRole("combobox",{name:"Address or postal code"});
  await page.getByRole("button",{name:"Use address search",exact:true}).click();await address.fill("Fixture Toronto");
  await expect(page.getByRole("alert").filter({hasText:"Address search is temporarily unavailable."})).toBeVisible();
  await expect(address).toHaveValue("Fixture Toronto");await expect(address).toBeFocused();
  await expect(page.getByRole("status").filter({hasText:"The map is temporarily unavailable."})).toBeVisible();
  const stoppedAt=state.tiles;
  await address.clear();await page.getByRole("combobox",{name:"Region",exact:true}).selectOption(ottawa);
  await page.getByRole("button",{name:"Search providers",exact:true}).last().click();
  await expect(page).toHaveURL(new RegExp("region="+ottawa));
  assert.equal(state.geocodes,1);assert.equal(state.tiles,stoppedAt);
 });
});

test("A geocoder failure does not disable a healthy map or falsely resolve its pin",{timeout:90000},async()=>{
 await withTileScenario("healthy",async(page,state)=>{
  state.geocoderUnavailable=true;await page.goto(origin+"/search");
  const map=page.getByRole("region",{name:"Map for choosing a property location"});
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  await map.click({position:{x:120,y:120}});
  await expect(page.getByRole("alert").filter({hasText:"Address search is temporarily unavailable."})).toBeVisible();
  await expect(page.locator(".myrealhub-map-pin-container")).toHaveCount(1);
  await expect(page.getByRole("combobox",{name:"Region",exact:true})).toHaveValue("");
  await expect(page.getByRole("status").filter({hasText:"Map loaded."})).toHaveText("Map loaded.");
  await expect(page.getByRole("button",{name:"Zoom map in"})).toBeEnabled();assert.equal(state.geocodes,1);
 });
});
