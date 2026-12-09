import http from 'node:http';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { createClient } from '@supabase/supabase-js';
const local=new AsyncLocalStorage();
process.once('message',async config=>{
 const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
 const admin=createClient(config.api,config.serviceKey,opts);
 const user=createClient(config.api,config.anonKey,opts);
 const fixtureAdmin=()=>config.noQuotaStore?null:admin;
 const fixtureProfile=async()=>{
  if(!config.accountId)return null;
  const r=await user.auth.getUser(config.token);
  if(r.error||r.data.user?.id!==config.accountId)throw Error('Fixture session unavailable');
  return {id:config.accountId,role:'user'};
 };
 const compiled={exports:{}};
 runInNewContext(config.bundle,{
  module:compiled,exports:compiled.exports,require:createRequire(import.meta.url),URL,URLSearchParams,
  Request,Response,Headers,TextDecoder,AbortSignal,Uint8Array,
  fixtureAdmin,fixtureProfile,fixtureHeaders:()=>local.getStore().headers,
  process:{env:{NODE_ENV:'production',VERCEL:'1',ABUSE_NETWORK_HASH_KEY:config.hashKey,GEOAPIFY_API_KEY:'fixture-geocoder-key-123456789012345'}},
  fetch:async(input,options)=>{
   const address=new URL(String(input));
   if(address.origin==='https://api.geoapify.com'){
    const target=new URL(address.pathname+address.search,config.upstream);return fetch(target,options);
   }
   if(address.origin!==config.api)throw Error('External networking forbidden');
   return fetch(input,options);
  }
 });
 const server=http.createServer(async(req,res)=>{
  const headers=new Headers();
  for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(','):value);
  // This is the controlled test edge. User-supplied edge identities are removed.
  headers.delete('x-vercel-forwarded-for');
  if(config.edgeIp)headers.set('x-vercel-forwarded-for',config.edgeIp);
  await local.run({headers},async()=>{
   try{
    if(req.url==='/search-admission'){
     try{await compiled.exports.admitLocationSearch();res.writeHead(200,{'Content-Type':'application/json'});res.end('{"ok":true}');}
     catch(error){res.writeHead(error.retryAfterSeconds?429:503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:error.message}}));}
     return;
    }
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const request=new Request('http://fixture.internal/api/location/resolve',{method:'POST',headers,body:Buffer.concat(chunks)});
    const response=await compiled.exports.POST(request);
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
   }catch{res.writeHead(503,{'Content-Type':'application/json'});res.end('{"error":{"message":"Fixture unavailable"}}');}
  });
 });
 server.listen(0,'127.0.0.1',()=>process.send({pid:process.pid,port:server.address().port}));
 process.on('message',message=>{
  if(message.type==='stop')server.close(()=>process.exit(0));
  if(message.type==='configure'){Object.assign(config,message.values);process.send({configured:true});}
 });
 process.on('disconnect',()=>server.close(()=>process.exit(0)));
});

