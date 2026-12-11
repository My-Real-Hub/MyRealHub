import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadServerModule } from "./helpers/server-module";
import type * as Actions from "../app/uploads/actions";
import { readImageReservation, type ImageUploadRequest } from "../lib/uploads/images";
const account="b9000000-0000-4000-8000-000000000001",operation="b9000000-0000-4000-8100-000000000001";
const path=account+"/_r7/b9000000-0000-4000-8200-000000000001.png";
const input:ImageUploadRequest={accountId:account,operationId:operation,purpose:"account_avatar",mimeType:"image/png",size:1,contentHash:"a".repeat(64)};
let actions:typeof Actions;
const f={profile:{id:account,role:"user"} as {id:string;role:string}|null,calls:[] as unknown[],signs:[] as unknown[],
 error:null as unknown,expired:false,uploaded:false,bad:false,throws:false,available:true,confirm:false};
before(async()=>{
 actions=await loadServerModule<typeof Actions>("app/uploads/actions.ts",{
  "@/lib/auth/session":"export const getCurrentProfile=async()=>f.profile;",
  "@/lib/supabase/server":String.raw`export const getServerSupabaseClient=async()=>({rpc:async(name,args)=>{
   f.calls.push({name,args});if(f.throws)throw Error('PRIVATE');
   if(name==='confirm_image_upload_signing')return {error:f.confirm?{message:'PRIVATE'}:null,data:!f.confirm};
   return {error:f.error,data:f.bad?{}:{
   actor_id:account,operation_id:operation,purpose:'account_avatar',bucket_id:'provider-profile-images',object_path:path,
   mime_type:'image/png',sign_until:new Date(Date.now()+(f.expired?-1000:600000)).toISOString(),uploaded:f.uploaded}};}});`,
  "@/lib/supabase/admin":String.raw`export const getSupabaseAdminClient=()=>f.available?{storage:{from:bucket=>({
   createSignedUploadUrl:async(path,options)=>{f.signs.push({bucket,path,options});return {error:null,data:{path,token:'upload-capability'}};}})}}:null;`,
 },{f,account,operation,path});
});
function reset(){f.profile={id:account,role:"user"};f.calls=[];f.signs=[];f.error=null;f.expired=false;f.uploaded=false;f.bad=false;f.throws=false;f.available=true;f.confirm=false;}
test("upload action reserves through the caller RPC before signing the exact path without upsert",async()=>{
 reset();const result=await actions.requestImageUpload(input);
 assert.equal(result.status,"ready");assert.equal(f.calls.length,2);
 assert.deepEqual(f.calls.map(call=>(call as {name:string}).name),["reserve_image_upload","confirm_image_upload_signing"]);
 assert.deepEqual(JSON.parse(JSON.stringify(f.signs)),[{bucket:"provider-profile-images",path,options:{upsert:false}}]);
 assert.deepEqual(Object.keys(result).sort(),["bucket","path","status","token"]);
});

test("a signing confirmation refused by closure never exposes the newly minted token",async()=>{
 reset();f.confirm=true;const result=await actions.requestImageUpload(input);
 assert.equal(f.signs.length,1);assert.equal(result.status,"error");
 assert.ok(!JSON.stringify(result).includes("upload-capability"));
 assert.ok(!JSON.stringify(result).includes("PRIVATE"));
});
test("invalid, switched and unauthorized accounts cannot reserve or sign",async()=>{
 for(const changed of [{...input,size:0},{...input,size:5242881},{...input,mimeType:"image/svg+xml"},{...input,operationId:"bad"}]){
  reset();assert.equal((await actions.requestImageUpload(changed)).status,"error");assert.equal(f.calls.length,0);
 }
 for(const profile of [null,{id:operation,role:"provider"}]){
  reset();f.profile=profile;assert.equal((await actions.requestImageUpload(input)).status,"error");assert.equal(f.calls.length,0);
 }
 reset();assert.equal((await actions.requestImageUpload({...input,purpose:"listing_image"})).status,"error");assert.equal(f.signs.length,0);
});
test("quota, malformed receipts, missing service setup and transport errors fail closed with safe messages",async()=>{
 reset();f.error={code:"PT429",details:'{"retry_after_seconds":61}',message:"PRIVATE"};
 const limited=await actions.requestImageUpload(input);assert.equal(limited.status,"error");
 assert.match(limited.status==="error"?limited.message:"",/2 minutes/);assert.equal(f.signs.length,0);
 for(const mode of ["bad","throws","available"] as const){
  reset();if(mode==="available")f.available=false;else f[mode]=true;
  const result=await actions.requestImageUpload(input);assert.equal(result.status,"error");assert.equal(f.signs.length,0);assert.ok(!JSON.stringify(result).includes("PRIVATE"));
 }
});
test("saved uploads recover even after the signing window; abandoned expired reservations are not re-signed",async()=>{
 reset();f.expired=true;const expired=await actions.requestImageUpload(input);
 assert.equal(expired.status,"error");assert.equal(expired.status==="error"&&expired.expired,true);assert.equal(f.signs.length,0);
 f.uploaded=true;const saved=await actions.requestImageUpload(input);assert.equal(saved.status,"uploaded");assert.equal(f.signs.length,0);
});
test("reservation parsing rejects cross-account, cross-purpose, path, bucket and MIME substitutions",()=>{
 const base={actor_id:account,operation_id:operation,purpose:"account_avatar",bucket_id:"provider-profile-images",object_path:path,
 mime_type:"image/png",sign_until:new Date().toISOString(),uploaded:false};
 assert.ok(readImageReservation(base,input));
 for(const changed of [{actor_id:operation},{operation_id:account},{purpose:"listing_image"},{bucket_id:"feedback-screenshots"},
 {object_path:path.replace("/_r7/","/../")},{mime_type:"image/svg+xml"},{uploaded:"false"},{sign_until:"bad"}]){
  assert.equal(readImageReservation({...base,...changed},input),null);
 }
});

