import { validId, validateCase } from './data-request.mjs';

export class PrivacyMaintenanceError extends Error {}

export function validateErasureCase(record, { fresh = false } = {}) {
  validateCase(record, 'review');
  if (!['deletion', 'both'].includes(record.kind) || record.deletion?.checkpoint_4_ready !== true) {
    throw new PrivacyMaintenanceError('This case is not approved for the erasure procedure');
  }
  for (const field of ['impact_acknowledgement_reference', 'approved_execution_plan_reference']) {
    if (typeof record.deletion[field] !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(record.deletion[field])) {
      throw new PrivacyMaintenanceError('Record the reviewed scope and execution-plan references first');
    }
  }
  for (const field of ['third_party_information', 'internal_records', 'legacy_and_external_copies', 'files', 'retention_or_legal_hold']) {
    if (!['reviewed', 'not_applicable'].includes(record.review?.[field])) {
      throw new PrivacyMaintenanceError('All supplemental searches, retention holds and shared-content decisions must be reviewed');
    }
  }
  if (fresh && Date.now() - Date.parse(record.verification.verified_at) > 24 * 60 * 60 * 1000) {
    throw new PrivacyMaintenanceError('Reverify ownership and destination before starting erasure');
  }
  return record;
}

export async function privacyRpc(client, name, args = {}) {
  const result = await client.rpc(name, args);
  if (result.error) throw new PrivacyMaintenanceError('Privacy database operation refused or unavailable; review the private case and retry safely');
  return result.data;
}

function validClaim(claim) {
  if (!claim || !['provider-profile-images', 'feedback-screenshots'].includes(claim.bucket)
    || typeof claim.path !== 'string' || claim.path.length < 1 || claim.path.length > 512
    || /[\\\u0000-\u001f\u007f]/.test(claim.path)
    || claim.path.split('/').some(part => !part || part === '.' || part === '..')) return false;
  try { validId(claim.id); validId(claim.lease); } catch { return false; }
  return true;
}

export async function runFileCleanup(client, { caseId = null, limit = 20, stage = false } = {}) {
  if (caseId !== null) validId(caseId);
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new PrivacyMaintenanceError('A cleanup batch must contain 1–20 jobs');
  const result = { staged: 0, removed: 0, retry: 0, needsAttention: 0 };
  if (stage) {
    if (caseId) throw new PrivacyMaintenanceError('Case file jobs are staged by the reviewed account-redaction transaction');
    result.staged = await privacyRpc(client, 'stage_file_cleanup', { target_limit: limit });
  }
  for (let i = 0; i < limit; i++) {
    const claim = await privacyRpc(client, 'claim_file_cleanup', { target_case_id: caseId });
    if (claim === null) break;
    if (claim?.blocked === true) { result.needsAttention++; continue; }
    if (!validClaim(claim)) throw new PrivacyMaintenanceError('Invalid cleanup claim; no Storage operation was attempted');
    let success = false;
    try {
      const removed = await client.storage.from(claim.bucket).remove([claim.path]);
      success = !removed.error;
    } catch { /* Record a retriable failure without echoing transport diagnostics. */ }
    const confirmed = await privacyRpc(client, 'finish_file_cleanup', {
      target_job_id: claim.id, target_lease: claim.lease, target_success: success,
    });
    if (confirmed === true) result.removed++;
    else { result.retry++; break; } // No immediate loop retry against an unavailable Storage service.
  }
  return result;
}

export async function beginErasure(client, record) {
  validateErasureCase(record, { fresh: true });
  return privacyRpc(client, 'begin_account_erasure', {
    target_case_id: record.case_id, target_subject_id: record.subject_id,
    target_email_digest: record.verification.confirmed_email_sha256,
    target_operator_reference: record.operator_reference,
  });
}

export async function redactAndClean(client, record) {
  validateErasureCase(record);
  await privacyRpc(client, 'redact_account_for_erasure', { target_case_id: record.case_id });
  await privacyRpc(client, 'stage_account_erasure_files', { target_case_id: record.case_id });
  const files = await runFileCleanup(client, { caseId: record.case_id });
  const state = await privacyRpc(client, 'check_account_erasure', { target_case_id: record.case_id });
  if (state?.subject_id !== record.subject_id) throw new PrivacyMaintenanceError('Case subject does not match');
  return { files, state };
}

export async function finishErasure(client, record) {
  validateErasureCase(record);
  const state = await privacyRpc(client, 'check_account_erasure', { target_case_id: record.case_id });
  if (state?.subject_id !== record.subject_id) throw new PrivacyMaintenanceError('Case subject does not match');
  if (state.state === 'complete') return { complete: true, replayed: true };
  if (state.state !== 'redacted' || state.remaining_objects !== 0 || state.unfinished_jobs !== 0) {
    throw new PrivacyMaintenanceError('Files or database redaction still require attention; Auth was not deleted');
  }
  const user = await client.auth.admin.getUserById(record.subject_id);
  if (user.error && user.error.status !== 404) throw new PrivacyMaintenanceError('Auth state could not be confirmed');
  if (user.data?.user) {
    if (state.auth_delete_ready !== true) throw new PrivacyMaintenanceError('The case is held or not ready; Auth was not deleted');
    const removed = await client.auth.admin.deleteUser(record.subject_id, false);
    if (removed.error) throw new PrivacyMaintenanceError('Auth removal is unconfirmed; preserve the case and retry');
  }
  const confirmed = await privacyRpc(client, 'finish_account_erasure', { target_case_id: record.case_id });
  if (confirmed !== true) throw new PrivacyMaintenanceError('Account closure has not been confirmed');
  return { complete: true, replayed: false };
}
