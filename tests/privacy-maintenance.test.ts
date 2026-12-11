import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { emailDigest, newCase } from '../scripts/lib/data-request.mjs';
import { beginErasure, finishErasure, redactAndClean, runFileCleanup, validateErasureCase } from '../scripts/lib/privacy-maintenance.mjs';

function approvedCase() {
  const record = newCase('both', new Date(Date.now() - 60000).toISOString());
  return { ...record, subject_id: randomUUID(), operator_reference: 'operator-1',
    verification: { verified_at: new Date().toISOString(), method: 'account-email-challenge',
      evidence_reference: 'proof-1', confirmed_email_sha256: emailDigest('synthetic@example.invalid'), recipient_confirmed: true },
    review: { ...record.review, third_party_information: 'reviewed', internal_records: 'reviewed',
      legacy_and_external_copies: 'reviewed', files: 'reviewed', retention_or_legal_hold: 'reviewed' },
    deletion: { ...record.deletion, checkpoint_4_ready: true, impact_acknowledgement_reference: 'impact-1', approved_execution_plan_reference: 'plan-1' },
  };
}

test('unverified, access-only, unreviewed and stale cases cannot begin erasure', async () => {
  const record = approvedCase();
  assert.equal(validateErasureCase(record), record);
  for (const changed of [
    { ...record, kind: 'access' },
    { ...record, deletion: { ...record.deletion, checkpoint_4_ready: false } },
    { ...record, review: { ...record.review, files: 'pending' } },
    { ...record, deletion: { ...record.deletion, approved_execution_plan_reference: 'someone@example.invalid' } },
    { ...record, verification: { ...record.verification, recipient_confirmed: false } },
  ]) await assert.rejects(beginErasure({}, changed));
  const old = newCase('deletion', new Date(Date.now() - 3 * 86400000).toISOString());
  await assert.rejects(beginErasure({}, { ...record, received_at: old.received_at,
    verification: { ...record.verification, verified_at: new Date(Date.now() - 2 * 86400000).toISOString() } }), /Reverify/);
});

test('cleanup only uses validated server-issued bucket/path/lease claims', async () => {
  let removed = false;
  for (const claim of [
    { id: randomUUID(), lease: randomUUID(), bucket: 'other-bucket', path: 'image.png' },
    { id: randomUUID(), lease: randomUUID(), bucket: 'provider-profile-images', path: '../secret' },
    { id: randomUUID(), lease: 'bad', bucket: 'feedback-screenshots', path: 'image.png' },
  ]) {
    const client = { rpc: async () => ({ data: claim, error: null }), storage: { from: () => ({ remove: async () => { removed = true; } }) } };
    await assert.rejects(runFileCleanup(client), /Invalid cleanup claim/);
  }
  assert.equal(removed, false);
});

test('a storage interruption records one retry and stops the batch', async () => {
  const claim = { id: randomUUID(), lease: randomUUID(), bucket: 'feedback-screenshots', path: 'synthetic/image.png' };
  const acknowledgements: unknown[] = [];
  let attempts = 0;
  const client = {
    rpc: async (name: string, args: unknown) => {
      if (name === 'claim_file_cleanup') return { data: claim, error: null };
      acknowledgements.push(args); return { data: false, error: null };
    },
    storage: { from: () => ({ remove: async () => { attempts++; throw new Error('PRIVATE_TRANSPORT'); } }) },
  };
  assert.deepEqual(await runFileCleanup(client), { staged: 0, removed: 0, retry: 1, needsAttention: 0 });
  assert.equal(attempts, 1);
  assert.deepEqual(acknowledgements, [{ target_job_id: claim.id, target_lease: claim.lease, target_success: false }]);
});

test('lost acknowledgement fails without inventing a successful deletion', async () => {
  const claim = { id: randomUUID(), lease: randomUUID(), bucket: 'feedback-screenshots', path: 'synthetic/image.png' };
  const client = {
    rpc: async (name: string) => name === 'claim_file_cleanup' ? { data: claim, error: null }
      : { data: null, error: { message: 'PRIVATE_DATABASE_DIAGNOSTICS' } },
    storage: { from: () => ({ remove: async () => ({ error: null }) }) },
  };
  await assert.rejects(runFileCleanup(client), error => {
    assert.ok(error instanceof Error); assert.ok(!error.message.includes('PRIVATE')); return true;
  });
});

test('unfinished files, mismatched subjects and holds cannot trigger Auth deletion', async () => {
  const record = approvedCase(); let deletes = 0;
  for (const state of [
    { state: 'redacted', subject_id: record.subject_id, remaining_objects: 1, unfinished_jobs: 0, auth_delete_ready: false },
    { state: 'redacted', subject_id: record.subject_id, remaining_objects: 0, unfinished_jobs: 0, auth_delete_ready: false },
    { state: 'redacted', subject_id: randomUUID(), remaining_objects: 0, unfinished_jobs: 0, auth_delete_ready: true },
  ]) {
    const client = { rpc: async () => ({ data: state, error: null }), auth: { admin: {
      getUserById: async () => ({ data: { user: { id: record.subject_id } }, error: null }),
      deleteUser: async () => { deletes++; return { error: null }; },
    } } };
    await assert.rejects(finishErasure(client, record));
  }
  assert.equal(deletes, 0);
});

test('a lost response after hard Auth deletion can finish safely on retry', async () => {
  const record = approvedCase(); let deletes = 0, finished = 0;
  const client = {
    rpc: async (name: string) => {
      if (name === 'check_account_erasure') return { error: null, data: { state: 'redacted', subject_id: record.subject_id,
        remaining_objects: 0, unfinished_jobs: 0, auth_delete_ready: false } };
      finished++; return { data: true, error: null };
    },
    auth: { admin: { getUserById: async () => ({ data: { user: null }, error: { status: 404 } }),
      deleteUser: async () => { deletes++; return { error: null }; } } },
  };
  assert.equal((await finishErasure(client, record)).complete, true);
  assert.equal(deletes, 0); assert.equal(finished, 1);
});

test('Auth transport failures do not mark the case complete', async () => {
  const record = approvedCase(); let finished = false;
  const client = {
    rpc: async (name: string) => {
      if (name === 'finish_account_erasure') finished = true;
      return { error: null, data: { state: 'redacted', subject_id: record.subject_id,
        remaining_objects: 0, unfinished_jobs: 0, auth_delete_ready: true } };
    },
    auth: { admin: { getUserById: async () => ({ data: { user: null }, error: { status: 503 } }) } },
  };
  await assert.rejects(finishErasure(client, record), /Auth state/); assert.equal(finished, false);
});

test('resuming redaction stages newly unreferenced case files before checking closure', async () => {
  const record = approvedCase(); const calls: string[] = [];
  const client = { rpc: async (name: string) => {
    calls.push(name);
    return { error: null, data: name === 'claim_file_cleanup' ? null
      : name === 'check_account_erasure' ? { subject_id: record.subject_id } : {} };
  } };
  await redactAndClean(client, record);
  assert.deepEqual(calls, ['redact_account_for_erasure', 'stage_account_erasure_files', 'claim_file_cleanup', 'check_account_erasure']);
});
