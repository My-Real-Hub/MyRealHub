import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type * as Geo from "../lib/location/geocoder";
import type * as Gate from "../lib/abuse/location";
let geo:typeof Geo,gate:typeof Gate;
const environment={NODE_ENV:"production",VERCEL:"1",GEOAPIFY_API_KEY:"fixture-private-geocoder-key-123456789",ABUSE_NETWORK_HASH_KEY:"fixture-private-network-key-123456789"};
const f={calls:[] as {url:string;options:RequestInit}[],admissions:0,blocked:false,status:200,body:JSON.stringify({features:[]}),retry:"61",
 rpcCalls:[] as {name:string;args:Record<string,unknown>}[],decision:{allowed:true,replayed:false} as Record<string,unknown>,error:null as unknown,missing:false};
before(async()=>{
 geo=await loadServerModule<typeof Geo>("lib/location/geocoder.ts",{
  "@/lib/abuse/location":String.raw`export class LocationAdmissionError extends Error {constructor(retry=null){super('Safe quota message');this.retryAfterSeconds=retry;}}
   export const admitGeocoderCall=async()=>{f.admissions++;if(f.blocked)throw new LocationAdmissionError(60);};`,
 },{process:{env:environment},f,Response,TextDecoder,AbortSignal,
 fetch:async(url:URL,options:RequestInit)=>{f.calls.push({url:String(url),options});return new Response(f.body,{status:f.status,headers:{"retry-after":f.retry}});}});
 gate=await loadServerModule<typeof Gate>("lib/abuse/location.ts",{
  "next/headers":"export const headers=async()=>new Headers({'x-vercel-forwarded-for':'203.0.113.9'});",
  "@/lib/supabase/admin":String.raw`export const getSupabaseAdminClient=()=>f.missing?null:{rpc:async(name,args)=>{
   f.rpcCalls.push({name,args});return {data:f.decision,error:f.error};}};`,
 },{process:{env:environment},f,Headers});
});
function reset(){f.calls=[];f.admissions=0;f.blocked=false;f.status=200;f.body=JSON.stringify({features:[]});f.retry="61";
 f.rpcCalls=[];f.decision={allowed:true,replayed:false};f.error=null;f.missing=false;environment.GEOAPIFY_API_KEY="fixture-private-geocoder-key-123456789";}
test("Geoapify requests use the fixed server-only origin, no cache or redirects, and budget every call",async()=>{
 reset();await geo.autocompleteAddress("Private street");await geo.reverseLocation(43.65,-79.38);
 assert.equal(f.admissions,2);assert.equal(f.calls.length,2);
 const address=new URL(f.calls[0].url);assert.equal(address.origin,"https://api.geoapify.com");assert.equal(address.pathname,"/v1/geocode/autocomplete");
 assert.equal(address.searchParams.get("filter"),"countrycode:ca");assert.equal(address.searchParams.get("text"),"Private street");
 for(const call of f.calls){assert.equal(call.options.cache,"no-store");assert.equal(call.options.redirect,"error");}
 assert.equal(new URL(f.calls[1].url).pathname,"/v1/geocode/reverse");
});
test("no key or exhausted quota produces zero upstream calls",async()=>{
 reset();environment.GEOAPIFY_API_KEY="";await assert.rejects(()=>geo.autocompleteAddress("Private street"));assert.equal(f.admissions,0);assert.equal(f.calls.length,0);
 reset();f.blocked=true;await assert.rejects(()=>geo.autocompleteAddress("Private street"));assert.equal(f.calls.length,0);
});
test("provider throttling, oversized responses and invalid JSON do not become successful address results",async()=>{
 reset();f.status=429;await assert.rejects(()=>geo.autocompleteAddress("Private street"),error=>(error as {retryAfterSeconds:number}).retryAfterSeconds===61);
 reset();f.body="x".repeat(262145);await assert.rejects(()=>geo.autocompleteAddress("Private street"));assert.equal(f.calls.length,1);
 reset();f.body="{bad";await assert.rejects(()=>geo.autocompleteAddress("Private street"));
});
test("trusted quota RPCs receive only HMAC identity and verified account, without address or caller operation IDs",async()=>{
 reset();await gate.admitLocationRequest(new Headers({"x-vercel-forwarded-for":"203.0.113.9"}),"b7600000-0000-4000-8000-000000000001");
 await gate.admitLocationSearch();await gate.admitGeocoderCall();
 assert.deepEqual(f.rpcCalls.map(c=>c.name),["admit_location_request","admit_location_search","admit_geocoder_call"]);
 assert.match(String(f.rpcCalls[0].args.target_network_hash),/^[a-f0-9]{64}$/);
 assert.equal(f.rpcCalls[0].args.target_account_id,"b7600000-0000-4000-8000-000000000001");
 assert.ok(!JSON.stringify(f.rpcCalls).includes("203.0.113"));assert.deepEqual(Object.keys(f.rpcCalls[2].args),[]);
});
test("malformed/replayed permits, missing setup, RPC failure and untrusted headers fail closed",async()=>{
 for(const decision of [{allowed:true,replayed:true},{allowed:true},{allowed:false,retry_after_seconds:0},null]){
  reset();f.decision=decision as unknown as Record<string,unknown>;await assert.rejects(()=>gate.admitGeocoderCall());
 }
 reset();f.decision={allowed:false,retry_after_seconds:61};await assert.rejects(()=>gate.admitGeocoderCall(),/2 minutes/);
 reset();f.missing=true;await assert.rejects(()=>gate.admitGeocoderCall(),/temporarily unavailable/);
 reset();f.error={code:"55P03",message:"PRIVATE diagnostics"};await assert.rejects(()=>gate.admitGeocoderCall(),error=>!String(error).includes("PRIVATE"));
 reset();await assert.rejects(()=>gate.admitLocationRequest(new Headers({"x-forwarded-for":"203.0.113.9"}),null));assert.equal(f.rpcCalls.length,0);
});

