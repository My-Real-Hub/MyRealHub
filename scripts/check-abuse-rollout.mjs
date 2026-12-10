import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const input=process.argv[2];
assert.ok(input,'Pass the catalog-only rollout check output');
const text=readFileSync(input,'utf8');
const parsed=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));
const meta=parsed.rows?.[0]?.metadata??parsed.metadata??parsed;
const expectedCleanup=!process.argv.includes('--expect-inactive');
const expectedDispatch=!process.argv.includes('--expect-dispatch-paused');
assert.equal(meta.migration_count,54,'Unexpected migration history');
assert.equal(meta.latest_migration,'20261209040000','Unexpected last migration');
assert.equal(meta.feedback_page_url_optional,true,'Feedback page URL must be optional');
assert.equal(meta.feedback_page_url_guard,true,'New feedback URLs must be guarded');
assert.equal(meta.feedback_private_select_closed,true,'Feedback administrator fields must stay inaccessible to clients');
assert.equal(meta.feedback_reply_columns_closed,true,'Feedback replies must use authorized RPCs');
assert.equal(meta.feedback_reply_constraints,2,'Feedback reply constraints must be present');
const tables=['abuse_quota_actions','abuse_quota_scopes','abuse_quota_rules','abuse_quota_fences','abuse_quota_operations',
 'abuse_quota_events','abuse_quota_policy_audit','conversation_write_receipts','image_upload_reservations','feedback_submission_receipts'];
assert.deepEqual(meta.tables.map(t=>t.name).sort(),tables.sort());
for(const table of meta.tables){
 assert.equal(table.owner,'postgres',table.name+' owner');assert.equal(table.rls,true,table.name+' RLS');
 assert.equal(table.client_or_service_raw_grant,false,table.name+' raw grants');
}
const serverOnly=new Set(['admit_location_request','admit_location_search','admit_geocoder_call','start_inquiry_email_attempt']);
const names=['create_inquiry_submission','send_contact_request_message','send_contact_request_message_once',
 'update_contact_request_conversation_status','update_contact_request_status_once','mark_contact_request_conversation_read',
 'get_conversation_write_receipt','submit_platform_feedback','submit_platform_feedback_once','get_feedback_submission_receipt',
 'reserve_image_upload','get_my_platform_feedback','get_my_platform_feedback_entry',
 'get_admin_platform_feedback_with_replies','update_platform_feedback_with_reply',...serverOnly];
assert.deepEqual(meta.public_functions.map(f=>f.name).sort(),names.sort(),'Public RPC set differs from reviewed contract');
for(const fn of meta.public_functions){
 assert.equal(fn.owner,'postgres',fn.name+' owner');assert.equal(fn.security_definer,true,fn.name+' security mode');
 assert.ok(fn.config.includes('search_path=""'),fn.name+' search path');
 assert.equal(fn.anonymous_execute,false,fn.name+' anonymous access');
 assert.equal(fn.authenticated_execute,!serverOnly.has(fn.name),fn.name+' user access');
 assert.equal(fn.service_execute,serverOnly.has(fn.name),fn.name+' service access');
}
assert.equal(meta.private_helper_api_grants,0,'Unmetered helpers must stay inaccessible');
assert.equal(meta.protected_raw_writes.length,6);
for(const row of meta.protected_raw_writes){
 assert.equal(row.insert,false,row.table+' raw insert');assert.equal(row.update,false,row.table+' raw update');assert.equal(row.delete,false,row.table+' raw delete');
}
assert.deepEqual(meta.storage_write_policies.map(p=>p.name).sort(),['image_uploads_no_client_delete','image_uploads_no_client_insert','image_uploads_no_client_update']);
for(const policy of meta.storage_write_policies){
 assert.equal(policy.permissive,'RESTRICTIVE');assert.deepEqual(policy.roles.slice().sort(),['anon','authenticated']);
 const expressions=String(policy.using)+String(policy.check);
 assert.ok(expressions.includes('provider-profile-images')&&expressions.includes('feedback-screenshots'));
}
assert.equal(meta.cleanup.active,expectedCleanup,'Unexpected cleanup activation');
assert.equal(meta.cleanup.schedule,'*/10 * * * *');assert.equal(meta.cleanup.database,'postgres');assert.equal(meta.cleanup.username,'postgres');
assert.equal(meta.dispatch_enabled,expectedDispatch,'Existing email delivery must match the expected state');
assert.equal(meta.dispatch_cron_active,expectedDispatch,'Existing email scheduling must match the expected state');
const ordered=rules=>rules.map(({action,scope,metric,window_seconds,allowance})=>({action,scope,metric,window_seconds,allowance}))
 .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
if(process.argv.includes('--reference')){
 const path=process.argv[process.argv.indexOf('--reference')+1];assert.ok(path);
 const reference=JSON.parse(readFileSync(path,'utf8'));
 assert.deepEqual(ordered(meta.rules),ordered(reference.rules),'Deployed allowances differ from the reviewed policy');
}
console.log(JSON.stringify({schema:54,privateTables:meta.tables.length,publicFunctions:meta.public_functions.length,
 rules:meta.rules.length,rawProtectedWritesClosed:true,privateHelpersClosed:true,storageWritesClosed:true,
 cleanupActive:meta.cleanup.active,dispatchEnabled:meta.dispatch_enabled,catalogChecks:'passed'}));

