import assert from "node:assert/strict";
import { before, test } from "node:test";
import { webcrypto } from "node:crypto";
import { File } from "node:buffer";
import { loadServerModule } from "./helpers/server-module";
import { digestText, storedIntent } from "../lib/abuse/stored-intent";
import type * as Client from "../lib/uploads/client";
const values=new Map<string,string>();
const storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);}};
const account="b9200000-0000-4000-8000-000000000001",path=account+"/_r7/b9200000-0000-4000-8200-000000000001.png";
let client:typeof Client;
const f={requests:[] as {operationId:string}[],uploads:0,uploaded:false,lost:false,denied:false,expired:false,blocked:false};
before(async()=>{client=await loadServerModule<typeof Client>("lib/uploads/client.ts",{
 "@/app/uploads/actions":String.raw`export const requestImageUpload=async input=>{
 f.requests.push(input);if(f.denied)return {status:'error',message:'Try again in 10 minutes.'};
 if(f.expired)return {status:'error',expired:true,message:'Expired'};
 return {status:f.uploaded?'uploaded':'ready',path,bucket:'provider-profile-images',token:'temporary-capability'};};`,
 "@/lib/supabase/client":String.raw`export const getSupabaseClient=()=>({storage:{from:()=>({
 uploadToSignedUrl:async()=>{f.uploads++;if(!f.blocked)f.uploaded=true;if(f.lost)throw Error('PRIVATE');return {error:f.blocked?{}:null};},
 getPublicUrl:()=>({data:{publicUrl:'https://fixture.invalid/photo.png'}})})}});`,
 },{f,path,sessionStorage:storage,crypto:webcrypto,TextEncoder});});
function reset(){values.clear();f.requests=[];f.uploads=0;f.uploaded=false;f.lost=false;f.denied=false;f.expired=false;f.blocked=false;}
const file=()=>new File([new Uint8Array([1,2,3])],"private-name.png",{type:"image/png"}) as unknown as globalThis.File;
test("stored intent preserves pending identity and will not replace uncertain changed content",async()=>{
 const entries=new Map<string,string>(),s={getItem:(key:string)=>entries.get(key)??null,setItem:(key:string,value:string)=>{entries.set(key,value);}};
 const hash=await digestText("private report body"),other=await digestText("changed");
 const first=storedIntent(s,"feedback",hash),retry=storedIntent(s,"feedback",hash),changed=storedIntent(s,"feedback",other);
 assert.equal(retry.operationId,first.operationId);assert.equal(changed.operationId,first.operationId);assert.equal(changed.matches,false);
 assert.ok(!JSON.stringify([...entries.values()]).includes("private report body"));
 first.finish("saved");assert.equal(storedIntent(s,"feedback",hash).operationId,first.operationId);
 assert.notEqual(storedIntent(s,"feedback",other).operationId,first.operationId);
});
test("blocked, silently failing, corrupt storage fails closed",()=>{
 const hash="a".repeat(64);
 assert.throws(()=>storedIntent({getItem:()=>{throw Error("blocked")},setItem:()=>{}},"key",hash));
 assert.throws(()=>storedIntent({getItem:()=>null,setItem:()=>{}},"key",hash));
 assert.throws(()=>storedIntent({getItem:()=>"{",setItem:()=>{}},"key",hash));
 for(const raw of ["null","false","0","[]"]) assert.throws(()=>storedIntent({getItem:()=>raw,setItem:()=>{}},"key",hash));
});
test("a lost Storage response recovers one saved object and reselecting reuses the same operation",async()=>{
 reset();f.lost=true;assert.equal((await client.uploadControlledImage(file(),account,"account_avatar")).status,"success");
 assert.equal(f.uploads,1);const id=f.requests[0].operationId;assert.ok(f.requests.every(r=>r.operationId===id));
 assert.equal((await client.uploadControlledImage(file(),account,"account_avatar")).status,"success");assert.equal(f.uploads,1);
 assert.ok(f.requests.every(r=>r.operationId===id));assert.ok(!JSON.stringify([...values.values()]).includes("temporary-capability"));assert.ok(!JSON.stringify([...values.keys()]).includes("private-name"));
});
test("a failed upload retries the same reservation and quota guidance is preserved",async()=>{
 reset();f.blocked=true;assert.equal((await client.uploadControlledImage(file(),account,"account_avatar")).status,"error");
 const id=f.requests[0].operationId;f.blocked=false;
 assert.equal((await client.uploadControlledImage(file(),account,"account_avatar")).status,"success");assert.equal(f.requests.at(-1)?.operationId,id);
 reset();f.denied=true;const result=await client.uploadControlledImage(file(),account,"account_avatar");
 assert.equal(result.status,"error");assert.match(result.status==="error"?result.message:"",/10 minutes/);assert.equal(f.uploads,0);
});
test("an expired unused reservation requires a new charged intent on explicit retry",async()=>{
 reset();f.expired=true;await client.uploadControlledImage(file(),account,"account_avatar");const old=f.requests[0].operationId;
 f.expired=false;assert.equal((await client.uploadControlledImage(file(),account,"account_avatar")).status,"success");assert.notEqual(f.requests.at(-1)?.operationId,old);
});
test("empty and unsafe files never request a reservation",async()=>{
 reset();for(const item of [new File([],"empty.png",{type:"image/png"}),new File(["<svg/>"],"bad.svg",{type:"image/svg+xml"})]){
 assert.equal((await client.uploadControlledImage(item as unknown as globalThis.File,account,"account_avatar")).status,"error");}
 assert.equal(f.requests.length,0);
});

