import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type * as Network from "../lib/abuse/network";
import { parseGeoapifyFeatures } from "../lib/location/geoapify-data";
let network:typeof Network;
before(async()=>{network=await loadServerModule<typeof Network>("lib/abuse/network.ts",{},{process:{env:{}}});});
const env={NODE_ENV:"production",VERCEL:"1",ABUSE_NETWORK_HASH_KEY:"fixture-only-private-network-key-123456789"};
test("only the trusted Vercel header controls production network identity",()=>{
 const base=network.networkQuotaSubject(new Headers({"x-vercel-forwarded-for":"203.0.113.9"}),env);
 for(const spoof of [{"x-forwarded-for":"198.51.100.1"},{"x-real-ip":"198.51.100.1"},{"forwarded":"for=198.51.100.1"},{"x-vercel-id":"invented"}] as Record<string,string>[]){
  assert.equal(network.networkQuotaSubject(new Headers({"x-vercel-forwarded-for":"203.0.113.9",...spoof}),env),base);
 }
 assert.match(base,/^[0-9a-f]{64}$/);assert.ok(!base.includes("203.0.113"));
 assert.notEqual(network.networkQuotaSubject(new Headers({"x-vercel-forwarded-for":"203.0.113.10"}),env),base);
});
test("missing, ambiguous and malformed production headers fail closed instead of trusting user alternatives",()=>{
 for(const value of ["","203.0.113.1,198.51.100.1","example.invalid","[2001:db8::1]","fe80::1%eth0","127.000.0.1"]){
  assert.throws(()=>network.networkQuotaSubject(new Headers({"x-vercel-forwarded-for":value,"x-forwarded-for":"203.0.113.1"}),env));
 }
 assert.throws(()=>network.networkQuotaSubject(new Headers({"x-vercel-id":"forged","x-forwarded-for":"203.0.113.1"}),{...env,VERCEL:undefined}));
 assert.throws(()=>network.networkQuotaSubject(new Headers({"x-vercel-forwarded-for":"203.0.113.1"}),{...env,ABUSE_NETWORK_HASH_KEY:"short"}));
});
test("IPv4-mapped IPv6 and rotating IPv6 /64 addresses share canonical budgets",()=>{
 assert.equal(network.canonicalNetworkAddress("::ffff:192.0.2.1"),"v4:192.0.2.1");
 assert.equal(network.canonicalNetworkAddress("0:0:0:0:0:ffff:c000:201"),"v4:192.0.2.1");
 assert.equal(network.canonicalNetworkAddress("2001:0db8:abcd:0012::1"),network.canonicalNetworkAddress("2001:db8:abcd:12:ffff:eeee:dddd:cccc"));
 assert.notEqual(network.canonicalNetworkAddress("2001:db8:abcd:13::1"),network.canonicalNetworkAddress("2001:db8:abcd:12::1"));
});
test("local development ignores spoofed headers and service-secret fallback remains private and domain-separated",()=>{
 const local={NODE_ENV:"development"};
 assert.equal(network.networkQuotaSubject(new Headers(),local),network.networkQuotaSubject(new Headers({"x-vercel-forwarded-for":"8.8.8.8"}),local));
 const fallback={NODE_ENV:"production",VERCEL:"1",SUPABASE_SERVICE_ROLE_KEY:"fixture-service-secret-1234567890123456789"};
 const hash=network.networkQuotaSubject(new Headers({"x-vercel-forwarded-for":"203.0.113.1"}),fallback);
 assert.match(hash,/^[a-f0-9]{64}$/);assert.notEqual(hash,fallback.SUPABASE_SERVICE_ROLE_KEY);
});
test("Geoapify results preserve Canadian region matching fields without untrusted extra properties",()=>{
 const result=parseGeoapifyFeatures({features:[{geometry:{type:"Point",coordinates:[-79.38,43.65]},properties:{
 country_code:" ca ",state:"Ontario",state_code:"ON",city:"Toronto",postcode:"M5V",housenumber:"1",street:"Main St",private_token:"discard"}}]});
 assert.equal(result.length,1);assert.equal(result[0].properties?.countrycode,"ca");assert.equal(result[0].properties?.statecode,"ON");
 assert.ok(!JSON.stringify(result).includes("private_token"));
 for(const geometry of [{type:"Point",coordinates:[null,43]},{type:"Point",coordinates:[-79,91]},{type:"LineString",coordinates:[-79,43]}]){
  assert.equal(parseGeoapifyFeatures({features:[{geometry,properties:{city:"Toronto"}}]}).length,0);
 }
 assert.throws(()=>parseGeoapifyFeatures({results:[]}));assert.equal(parseGeoapifyFeatures({features:[]}).length,0);
});

