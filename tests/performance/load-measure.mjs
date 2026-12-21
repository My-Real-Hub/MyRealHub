import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, cpus, freemem, totalmem } from "node:os";
import { join } from "node:path";

const base = "http://127.0.0.1:3290";
const project = process.env.R11_LOAD_PROJECT;
assert.match(project ?? "", /^myrealhub-r11-load-\d+-\d+$/);
assert.equal(process.env.INQUIRY_EMAIL_WORKER_ENABLED, "false");
assert.ok(process.env.SUPABASE_SERVICE_ROLE_KEY);
const config = readFileSync("supabase/config.toml", "utf8");
assert.ok(config.includes('project_id = "' + project + '"'));
const apiPort = Number(config.match(/\[api\][\s\S]*?\nport = (\d+)/)?.[1]);
assert.ok([57021,58021,59021,60021,61021,62021].includes(apiPort));
const api = "http://127.0.0.1:" + apiPort;
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, api);
const reportDirectory = process.env.R11_LOAD_REPORT_DIRECTORY;
const smoke = process.argv.includes("--smoke");
assert.ok(process.argv.slice(2).every(arg => arg === "--smoke"));
const concurrency = smoke ? 5 : 25;
const samples = smoke ? 25 : 250;
const warmup = concurrency;
const timeoutMs = 30000;
const round = value => Math.round(value * 10) / 10;
const percentile = (values, fraction) => [...values].sort((a,b) => a-b)[Math.ceil(values.length * fraction) - 1];
const sql = statement => execFileSync("docker", ["exec", "-i", "supabase_db_" + project, "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", "-At"],
  { input: statement, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 30000, maxBuffer: 8*1024*1024 }).trim();
const anonymous = { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
const toronto = sql("select id from public.service_regions where province_code='ON' and name='Toronto';");
const cases = [
  ["browse", "", "true", 1],
  ["browse middle", "", "true", 238],
  ["browse last", "", "true", 475],
  ["category", "?category=load-lawyers", "p.category_id=(select id from public.categories where slug='load-lawyers')", 1],
  ["keyword", "?q=Lakeside", "p.bio ilike '%Lakeside%'", 1],
  ["selective", "?q=Cedargrove", "p.bio ilike '%Cedargrove%'", 1],
  ["empty", "?q=NoMatchesHere", "false", 1],
  ["language", "?language=load-punjabi", "substring(p.slug from 8)::integer%79=0", 1],
  ["region", "?region=" + toronto, "p.city='Toronto'", 1],
  ["province", "?province=ON", "p.province_state='ON'", 1],
  ["category alias", "?service=load-lawyers", "p.category_id=(select id from public.categories where slug='load-lawyers')", 1],
  ["keyword category", "?q=Lawyers", "p.category_id=(select id from public.categories where slug='load-lawyers')", 1],
  // Existing keyword semantics include the matched specialty's parent category.
  ["keyword specialty", "?q=Commercial", "(p.category_id=(select id from public.categories where slug='load-agents') or substring(p.slug from 8)::integer%23=1)", 1],
  ["combined", "?language=load-english&specialty=load-commercial", "substring(p.slug from 8)::integer%23=1", 1],
  ["combined last", "?language=load-english&specialty=load-commercial", "substring(p.slug from 8)::integer%23=1", 21],
];
const dataset = JSON.parse(sql(`select json_build_object('providers',count(*),'active',count(*) filter(where status='active'),
  'row_security',(select relrowsecurity from pg_class where oid='public.provider_profiles'::regclass),
  'policies',(select count(*) from pg_policies where schemaname='public' and tablename='provider_profiles'),
  'postgres',version()) from public.provider_profiles;`));
assert.equal(dataset.providers,10000); assert.equal(dataset.active,9500); assert.equal(dataset.row_security,true);
assert.ok(dataset.policies>0);
const hardware = { platform: process.platform, node: process.version, cpu: cpus()[0]?.model,
  availableParallelism: availableParallelism(), memoryBytes: totalmem(), freeMemoryBytesBeforeRun: freemem() };
const reports = [];
let child;
let lastLocationFinished = 0;

function truth(predicate) {
  // Independent uncapped query under the real anonymous column grants and RLS.
  return JSON.parse(sql(`begin; set local role anon;
    select coalesce(jsonb_agg(jsonb_build_object('slug',slug,'tags',tags) order by business_name nulls last,id),'[]'::jsonb) from (
      select p.id,p.slug,p.business_name,least(count(l.language_id),2)::integer tags
      from public.provider_profiles p join public.provider_languages l on l.provider_profile_id=p.id
      where p.status='active' and ${predicate} group by p.id
    ) q; rollback;`).split("\n").find(line => line.startsWith("[")));
}
function validate(body, expected, page) {
  assert.doesNotMatch(body,/could not be loaded|temporarily paused|could not be applied|NEXT_HTTP_ERROR_FALLBACK/);
  const cards = Array.from(body.matchAll(/<a\b[^>]*href="\/providers\/(sample-\d+)"[^>]*>View profile<\/a>/g),m=>m[1]);
  const articles = body.match(/<article\b[^>]*>[\s\S]*?<\/article>/g) ?? [];
  assert.equal(cards.length,articles.length);
  assert.equal(new Set(cards).size,cards.length);
  const slice = expected.slice((page-1)*20,page*20);
  assert.deepEqual(cards,slice.map(row=>row.slug));
  assert.ok(body.includes(expected.length + " provider" + (expected.length===1?"":"s") + " available"));
  assert.equal(body.includes('aria-label="Next page,'),page*20<expected.length);
  assert.equal(body.includes('aria-label="Previous page,'),page>1);
  articles.forEach((article,i)=>assert.equal((article.match(/>(English|French|Punjabi)<\/span>/g)??[]).length,slice[i].tags));
  if (!expected.length) assert.match(body,/No providers found/);
}
async function request(query, expected, page, visitor) {
  const route = "/search" + query + (page>1?(query?"&":"?")+"page="+page:"");
  const start = performance.now();
  let status;
  try {
    const response = await fetch(base+route,{ headers:{"accept-encoding":"identity","x-vercel-forwarded-for":"192.0.2."+(visitor+1)},
      redirect:"error",signal:AbortSignal.timeout(timeoutMs) });
    status = response.status;
    const body = await response.text();
    const result = { ms: round(performance.now()-start),status,bytes:Buffer.byteLength(body) };
    if (status===429 || body.includes("Location search is busy.")) return {...result,kind:"limited"};
    if (status>=500) return {...result,kind:"server"};
    if (status!==200) return {...result,kind:"http"};
    if (body.includes("Location search is temporarily unavailable.")) return {...result,kind:"application"};
    try { validate(body,expected,page); } catch (error) { return {...result,kind:"content",reason:error.message.split("\n")[0].slice(0,160)}; }
    return {...result,kind:"success"};
  } catch (error) {
    return {ms:round(performance.now()-start),status,kind:["TimeoutError","AbortError"].includes(error.name)?"timeout":"network"};
  }
}
async function batch(count, query, expected, page) {
  let cursor=0,active=0,maxActive=0;
  const results=[];
  const start=performance.now();
  await Promise.all(Array.from({length:concurrency},async(_,visitor)=>{
    for (;;) {
      const index=cursor++;if(index>=count)break;
      active++;maxActive=Math.max(active,maxActive);
      try { results[index]=await request(query,expected,page,visitor); } finally { active--; }
    }
  }));
  return {results,maxActive,elapsedMs:round(performance.now()-start)};
}
try {
  const cap=await fetch(api+"/rest/v1/provider_profiles?select=id&limit=1001",{headers:anonymous,signal:AbortSignal.timeout(timeoutMs)});
  assert.equal(cap.status,200); assert.equal((await cap.json()).length,1000);
  child=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","3290","--keepAliveTimeout","120000"],
    {env:process.env,stdio:["ignore","pipe","pipe"]});
  let serverLog="";
  child.stderr.on("data",chunk=>{serverLog=(serverLog+chunk.toString()).slice(-12000);});
  await new Promise((ready,reject)=>{
    const timer=setTimeout(()=>reject(new Error("App startup timed out")),30000);
    child.once("error",reject);child.once("exit",()=>{clearTimeout(timer);reject(new Error("App exited"));});
    child.stdout.on("data",chunk=>{if(/ready in/i.test(chunk.toString())){clearTimeout(timer);ready();}});
  });
  console.log(JSON.stringify({dataset,concurrency,samplesPerCase:samples,warmupPerCase:warmup,apiRowLimitVerified:1000,smoke}));
  // Catch fixture/reference integration mistakes before a timed phase starts.
  for(const [name,query,predicate,page] of cases){
    const result=await request(query,truth(predicate),page,0);
    assert.equal(result.kind,"success","Preflight failed for "+name+": "+JSON.stringify(result));
  }
  console.log("All fifteen real-API reference preflights passed.");
  for(const [name,query,predicate,page] of cases){
    const location=name==="region"||name==="province";
    if(location && lastLocationFinished){
      while(Date.now()-lastLocationFinished<61000){
        const remaining=61000-(Date.now()-lastLocationFinished);
        console.log("Waiting for unchanged location quota window:",Math.ceil(remaining/1000),"seconds");
        await new Promise(resolve=>setTimeout(resolve,Math.min(remaining,15000)));
      }
    }
    const expected=truth(predicate);
    const warm=await batch(warmup,query,expected,page);
    assert.ok(warm.results.every(result=>result.kind==="success"),"Warm-up failed for "+name+": "+JSON.stringify(warm.results.filter(result=>result.kind!=="success")));
    const measured=await batch(samples,query,expected,page);
    if(location)lastLocationFinished=Date.now();
    const counts=Object.fromEntries(["success","server","network","timeout","application","http","content","limited"].map(kind=>[kind,measured.results.filter(result=>result.kind===kind).length]));
    const p95Ms=percentile(measured.results.map(result=>result.ms),.95);
    const failureRate=(counts.server+counts.network+counts.timeout+counts.application+counts.http)/samples;
    const passed=p95Ms<1000 && failureRate<.01 && counts.content===0 && counts.limited===0;
    const report={name,page,eligible:expected.length,samples,concurrency,maxActive:measured.maxActive,warmup,
      p50Ms:percentile(measured.results.map(result=>result.ms),.5),p95Ms,maxMs:Math.max(...measured.results.map(result=>result.ms)),
      counts,failureRate,elapsedMs:measured.elapsedMs,requestsPerSecond:round(samples/(measured.elapsedMs/1000)),passed,
      htmlBytes:measured.results.find(result=>result.kind==="success")?.bytes};
    reports.push(report);console.log(JSON.stringify(report));
    writeFileSync(join(reportDirectory,"progress.json"),JSON.stringify(reports,null,2)+"\n");
  }
  const jobs=JSON.parse(sql("select json_build_object('http_queue',(select count(*) from net.http_request_queue),'email_jobs',(select count(*) from app_private.inquiry_email_jobs),'active_schedules',(select count(*) from cron.job where active),'geocoder_calls',(select count(*) from app_private.abuse_quota_operations where action='geocoder_call'),'location_admissions',(select count(*) from app_private.abuse_quota_operations where action='location_search'));"));
  assert.deepEqual(jobs,{http_queue:0,email_jobs:0,active_schedules:0,geocoder_calls:0,location_admissions:2*(samples+warmup+1)});
  const report={checkedAt:new Date().toISOString(),sourceHead:process.env.R11_LOAD_SOURCE_HEAD,project,dataset,hardware,
    protocol:{concurrency,samplesPerCase:samples,warmupPerCase:warmup,preflightRequests:cases.length,timeoutMs,locationQuotaUnchanged:true,
      locationPhasesSeparateWindows:true,requestTiming:"request start through full uncompressed HTML body",arrivalModel:"closed-loop, no think time",
      expectedRows:"independent uncapped anonymous SQL",timeoutSamplesIncluded:true},
    cases:reports,sideEffects:jobs,smoke,acceptanceEligible:!smoke,acceptancePassed:!smoke&&reports.every(result=>result.passed)};
  writeFileSync(join(reportDirectory,smoke?"smoke.json":"load.json"),JSON.stringify(report,null,2)+"\n");
  if(!smoke&&!report.acceptancePassed)process.exitCode=1;
  // No request URL, environment or connection key is persisted in application logs.
  if(serverLog)writeFileSync(join(reportDirectory,"app-errors.log"),serverLog.replace(/eyJ[A-Za-z0-9_.-]+|sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g,"[redacted]"));
} finally {
  if(child?.pid&&child.exitCode===null&&child.signalCode===null){const exited=once(child,"exit");child.kill();await exited;}
}
