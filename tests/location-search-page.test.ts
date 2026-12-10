import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type * as Search from "../app/search/page";
let page:typeof Search;
const f={blocked:true,calls:0};
before(async()=>{
 page=await loadServerModule<typeof Search>("app/search/page.tsx",{
  "next/link":"export default function Link(){return null}",
  "next/form":"export default function Form(){return null}",
  "@/lib/abuse/location":String.raw`export class LocationAdmissionError extends Error{constructor(){super('Location search is busy. Try again in 2 minutes.');}}
  export const admitLocationSearch=async()=>{f.calls++;if(f.blocked)throw new LocationAdmissionError()};`,
  "@/lib/auth/session":"export const getCurrentProfile=async()=>{throw Error('Location quota must run before session or database reads')};",
  "@/lib/supabase/server":"export const getServerSupabaseClient=async()=>{throw Error('Unbudgeted directory work')};",
  "@/lib/saved-providers":"export const getSavedProviderIds=async()=>new Set();",
  "@/components/providers/provider-location-search-fields":"export const ProviderLocationSearchFields=()=>null;",
  "@/components/providers/save-provider-button":"export const SaveProviderButton=()=>null;",
 },{f,process:{env:{NODE_ENV:"production"}}});
});
test("blocked location-filtered searches stop before directory/session reads and retain a retry link",async()=>{
 f.calls=0;for(const query of [{province:"ON"},{region:"example-region"},{province:["ON","BC"]}]){
  const result=await page.default({searchParams:Promise.resolve(query)});
  const serialized=JSON.stringify(result);assert.match(serialized,/2 minutes/);assert.match(serialized,/Try this search again/);assert.match(serialized,/Browse all providers/);
 }
 assert.equal(f.calls,3);
});
test("ordinary public browsing does not invoke the location-filter quota",async()=>{
 f.calls=0;await assert.rejects(()=>page.default({searchParams:Promise.resolve({})}),/quota must run before/);assert.equal(f.calls,0);
});

