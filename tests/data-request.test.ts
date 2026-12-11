import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import {
  CASE_ROOT, buildReviewSql, emailDigest, newCase, saveNewCase,
  validId, validateCase, verifyMigrationFiles,
} from '../scripts/lib/data-request.mjs';

const receivedAt = new Date(Date.now() - 60000).toISOString();
function verifiedCase() {
  return {
    ...newCase('both', receivedAt), subject_id: randomUUID(), operator_reference: 'operator-1',
    verification: {
      verified_at: new Date().toISOString(), method: 'account-email-challenge',
      evidence_reference: 'challenge-1', confirmed_email_sha256: emailDigest('synthetic@example.invalid'),
      recipient_confirmed: true,
    },
  };
}

test('new cases are opaque, pending review, and do not authorize erasure', () => {
  const record = newCase('both', receivedAt);
  assert.equal(validId(record.case_id), record.case_id);
  assert.equal(record.subject_id, null);
  assert.equal(record.verification.recipient_confirmed, false);
  assert.equal(record.deletion.checkpoint_4_ready, false);
  assert.equal(record.review.third_party_information, 'pending');
  assert.equal(Date.parse(record.access_response_target!) - Date.parse(receivedAt), 30 * 86400000);
  assert.equal(newCase('deletion', receivedAt).access_response_target, null);
  assert.throws(() => newCase('unknown'), /Kind/);
  assert.throws(() => newCase('access', '2026-02-30T00:00:00.000Z'), /ISO/);
});

test('case identifiers reject nil IDs, path traversal and SQL injection', () => {
  for (const input of ['00000000-0000-0000-0000-000000000000', '../case', "'; drop table auth.users;--", randomUUID().toUpperCase(), '']) {
    assert.throws(() => validId(input), /UUID/);
  }
});

test('review requires a verified owner, confirmed destination and opaque evidence', async () => {
  const record = verifiedCase();
  assert.equal(validateCase(record, 'review'), record);
  for (const verification of [
    { ...record.verification, recipient_confirmed: false },
    { ...record.verification, recipient_confirmed: 'false' },
    { ...record.verification, confirmed_email_sha256: "'; select 'unsafe" },
    { ...record.verification, verified_at: '2000-01-01T00:00:00.000Z' },
    { ...record.verification, method: 'email-from-header' },
    { ...record.verification, evidence_reference: 'someone@example.invalid' },
  ]) {
    await assert.rejects(buildReviewSql({ ...record, verification }, 'review'));
  }
  await assert.rejects(buildReviewSql({ ...record, project_ref: 'other-project' }, 'plan'), /target project/);
  await assert.rejects(buildReviewSql(record, 'delete'), /Mode/);
  await assert.rejects(buildReviewSql(record, 'review', { maxRows: 10001 }), /bounds/);
});

test('read-only SQL has fixed schema guard and no unresolved inputs', async () => {
  const record = verifiedCase();
  const sql = await buildReviewSql(record, 'review');
  assert.match(sql, /begin isolation level repeatable read read only;/);
  assert.match(sql, /data_request_verified_recipient_changed_or_unconfirmed/);
  assert.match(sql, /data_request_schema_review_required/);
  assert.match(sql, /rollback;/);
  assert.doesNotMatch(sql, /__[A-Z_]+__/);
  assert.doesNotMatch(sql, /\b(insert|update|delete|truncate|grant|create|alter)\s+(into|table|function|on|public\.)/i);
  assert.match(sql, new RegExp(record.subject_id));
});

test('email digest is normalized without printing/storing a raw destination in SQL', async () => {
  assert.equal(emailDigest(' SYNTHETIC@example.invalid '), emailDigest('synthetic@example.invalid'));
  assert.throws(() => emailDigest('not-an-email'), /email/);
  const sql = await buildReviewSql(verifiedCase(), 'review');
  assert.ok(!sql.includes('synthetic@example.invalid'));
  const plan = await buildReviewSql({ ...verifiedCase(), verification: null }, 'plan');
  assert.match(plan, /'plan'/);
});

test('private case writes never replace an existing log', async () => {
  const record = newCase('access', receivedAt);
  const root = join(CASE_ROOT, 'unit-' + randomUUID());
  const path = await saveNewCase(record, root);
  try {
    await assert.rejects(saveNewCase({ ...record, kind: 'deletion' }, root), { code: 'EEXIST' });
    assert.equal(JSON.parse(await readFile(path, 'utf8')).kind, 'access');
  } finally {
    await unlink(path);
    await rmdir(join(root, record.case_id));
    await rmdir(root);
  }
});

test('a changed migration history requires an intentional scope review', async () => {
  await verifyMigrationFiles();
  const root = join(CASE_ROOT, 'schema-' + randomUUID());
  const migrations = join(root, 'supabase/migrations');
  await mkdir(migrations, { recursive: true });
  const file = join(migrations, '20990101000000_unreviewed.sql');
  await writeFile(file, '-- synthetic, not an executable migration\n', { flag: 'wx' });
  try {
    await assert.rejects(verifyMigrationFiles(root), /Schema changed/);
  } finally {
    await unlink(file);
    await rmdir(migrations);
    await rmdir(join(root, 'supabase'));
    await rmdir(root);
  }
});
