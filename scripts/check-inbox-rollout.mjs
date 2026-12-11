import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const input=process.argv[2],before=process.argv.includes('--before');
assert.ok(input,'Pass the R8 catalog-only verification output');
function metadata(path){
 const text=readFileSync(path,'utf8'),parsed=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));
 return parsed.rows?.[0]?.metadata??parsed.metadata??parsed;
}
const meta=metadata(input);
const history=readdirSync(join(root,'supabase/migrations')).filter(name=>name.endsWith('.sql')).sort()
 .map(name=>{const [version,...parts]=name.slice(0,-4).split('_');return {version,name:parts.join('_')}});
assert.equal(history.length,56,'Unexpected local migration set; review a new rollout boundary');
assert.deepEqual(meta.history,history.slice(0,before?54:56),'Hosted migration history differs from the reviewed source');
assert.deepEqual(Object.keys(meta.dependencies).sort(),['account_guard','conversation_guard','quota_guard','sha256'].sort(),'Dependency projection incomplete');
assert.ok(Object.values(meta.dependencies).every(value=>value===true),'Required existing database dependency missing');
assert.ok(before||process.argv.includes('--isolated')||process.argv.includes('--reference'),'A production post-check requires the isolated reference');
const expected=['app_private.inbox_request_rows','app_private.inbox_thread_summaries',
 'public.get_my_inbox_page','public.get_my_inbox_thread','public.mark_my_inbox_thread_read'];
assert.deepEqual(meta.functions.map(fn=>fn.schema+'.'+fn.name).sort(),before?[]:expected.sort(),'Unexpected R8 function set');
for(const fn of meta.functions){
 const publicRpc=fn.schema==='public';
 assert.equal(fn.owner,'postgres',fn.name+' owner');assert.equal(fn.security_definer,publicRpc,fn.name+' security mode');
 assert.equal(fn.anonymous_execute,false,fn.name+' anonymous execution');
 assert.equal(fn.service_execute,false,fn.name+' service execution');
 assert.equal(fn.authenticated_execute,publicRpc,fn.name+' user execution');
 assert.equal(fn.unexpected_config_count,0,fn.name+' unexpected settings');
 assert.deepEqual(fn.config,publicRpc?['lock_timeout=2s','search_path=""','statement_timeout=5s']:['search_path=""'],fn.name+' settings');
 assert.match(fn.definition_hash,/^[0-9a-f]{32}$/,fn.name+' definition digest');
}
const indexes=['contact_request_messages_inbox_order_idx','contact_requests_consumer_inbox_idx','contact_requests_provider_inbox_idx'];
assert.deepEqual(meta.indexes.map(index=>index.name).sort(),before?[]:indexes.sort(),'Unexpected R8 indexes');
for(const index of meta.indexes){assert.equal(index.schema,'public');assert.equal(index.valid,true,index.name+' valid');assert.equal(index.ready,true,index.name+' ready')}
if(process.argv.includes('--reference')){
 const path=process.argv[process.argv.indexOf('--reference')+1];assert.ok(path,'Pass the isolated reference');
 const reference=metadata(path);
 for(const fn of meta.functions){
  const expected=reference.functions.find(value=>value.schema===fn.schema&&value.name===fn.name);
  assert.ok(expected,fn.name+' missing from isolated reference');
  assert.equal(fn.arguments,expected.arguments,fn.name+' argument contract');
  assert.equal(fn.definition_hash,expected.definition_hash,fn.name+' source differs from isolated verification');
 }
 for(const index of meta.indexes){
  const expected=reference.indexes.find(value=>value.name===index.name);
  assert.ok(expected,index.name+' missing from isolated reference');
  assert.equal(index.definition,expected.definition,index.name+' definition differs');
 }
}
assert.deepEqual(Object.keys(meta.runtime).sort(),['delivery_enabled','delivery_schedule_active','quota_cleanup_active'].sort(),'Runtime projection incomplete');
for(const [name,value] of Object.entries(meta.runtime))
 assert.equal(value,!process.argv.includes('--isolated'),'Preserve expected '+name);
console.log(JSON.stringify({stage:before?'before':'after',schema:meta.history.length,functions:meta.functions.length,
 indexes:meta.indexes.length,catalogChecks:'passed',runtime:meta.runtime}));
