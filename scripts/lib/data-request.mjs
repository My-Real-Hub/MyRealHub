import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const CASE_ROOT = join(REPO_ROOT, 'audit-artifacts/r9/data-requests');
export const REVIEWED_SCHEMA = Object.freeze({
  // Migration 61 adds only fixed, system-wide error counters and health RPCs.
  // No subject information, request details or new file references are stored.
  count: 61,
  latest: '20261216010000',
  sha256: 'b6bc6d364850780a9ff591bdbbf192c58545fd91677496f22567927d8d62ce51',
});
export const PROJECT_REF = 'eywzwkfeghbhwtsnjuti';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DIGEST = /^[0-9a-f]{64}$/;
const KINDS = ['access', 'deletion', 'both'];

export function validId(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new Error('A canonical, non-nil UUID is required');
  return value;
}

function timestamp(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
      || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) {
    throw new Error(`${label} must be an ISO UTC timestamp with milliseconds`);
  }
  return value;
}

export function emailDigest(email) {
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email.trim())) {
    throw new Error('A canonical account email is required');
  }
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

export function newCase(kind, receivedAt = new Date().toISOString()) {
  if (!KINDS.includes(kind)) throw new Error('Kind must be access, deletion or both');
  timestamp(receivedAt, 'received_at');
  return {
    format_version: 1, case_id: randomUUID(), project_ref: PROJECT_REF,
    kind, received_at: receivedAt, status: 'received', subject_id: null,
    // An internal planning date, not an automatic legal extension or deletion deadline.
    access_response_target: kind === 'deletion' ? null
      : new Date(Date.parse(receivedAt) + 30 * 86400000).toISOString(),
    operator_reference: null,
    verification: {
      verified_at: null, method: null, evidence_reference: null,
      confirmed_email_sha256: null, recipient_confirmed: false,
    },
    review: {
      third_party_information: 'pending', internal_records: 'pending',
      legacy_and_external_copies: 'pending', files: 'pending',
      retention_or_legal_hold: 'pending', disclosure_reasons_reference: null,
    },
    deletion: {
      requested_scope_reference: null, impact_acknowledgement_reference: null,
      approved_execution_plan_reference: null, checkpoint_4_ready: false,
      completed_at: null, residual_copies_reference: null,
    },
    completion: {
      response_at: null, secure_delivery_reference: null,
      temporary_copy_cleanup_due_at: null, temporary_copy_cleaned_at: null,
    },
  };
}

export function validateCase(record, mode) {
  if (!record || record.format_version !== 1 || record.project_ref !== PROJECT_REF) {
    throw new Error('Unsupported case format or target project');
  }
  validId(record.case_id);
  validId(record.subject_id);
  if (!KINDS.includes(record.kind)) throw new Error('Unsupported request kind');
  timestamp(record.received_at, 'received_at');
  if (!['plan', 'review'].includes(mode)) throw new Error('Mode must be plan or review');
  if (mode === 'review') {
    const v = record.verification;
    if (!v || !['account-session', 'account-email-challenge', 'authorized-representative'].includes(v.method)
        || v.recipient_confirmed !== true || typeof v.confirmed_email_sha256 !== 'string'
        || !DIGEST.test(v.confirmed_email_sha256)) {
      throw new Error('Review requires recorded ownership verification and confirmed recipient');
    }
    timestamp(v.verified_at, 'verified_at');
    if (Date.parse(v.verified_at) < Date.parse(record.received_at)
        || Date.parse(v.verified_at) > Date.now() + 60000) throw new Error('Invalid verification time');
    for (const value of [record.operator_reference, v.evidence_reference]) {
      if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(value)) {
        throw new Error('Use opaque operator/evidence references, without personal information');
      }
    }
  }
  return record;
}

export async function verifyMigrationFiles(root = REPO_ROOT) {
  const versions = (await readdir(join(root, 'supabase/migrations')))
    .filter(name => /^\d{14}_.+\.sql$/.test(name)).map(name => name.slice(0, 14)).sort();
  if (versions.length !== REVIEWED_SCHEMA.count || versions.at(-1) !== REVIEWED_SCHEMA.latest
      || createHash('sha256').update(versions.join(',')).digest('hex') !== REVIEWED_SCHEMA.sha256) {
    throw new Error('Schema changed: review the data-request scope before preparing SQL');
  }
}

export async function buildReviewSql(record, mode, { maxRows = 5000, maxBytes = 25 * 1024 * 1024 } = {}) {
  validateCase(record, mode);
  if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > 10000
      || !Number.isInteger(maxBytes) || maxBytes < 1024 || maxBytes > 50 * 1024 * 1024) {
    throw new Error('Review size bounds are invalid');
  }
  await verifyMigrationFiles();
  let sql = await readFile(join(REPO_ROOT, 'supabase/operations/review-data-request.sql'), 'utf8');
  const replacements = {
    CASE_ID: record.case_id, SUBJECT_ID: record.subject_id, MODE: mode,
    EMAIL_DIGEST: mode === 'review' ? record.verification.confirmed_email_sha256 : '',
    MAX_ROWS: String(maxRows), MAX_BYTES: String(maxBytes),
    SCHEMA_COUNT: String(REVIEWED_SCHEMA.count), SCHEMA_SHA256: REVIEWED_SCHEMA.sha256,
  };
  for (const [key, value] of Object.entries(replacements)) sql = sql.replaceAll(`__${key}__`, value);
  if (/__[A-Z_]+__/.test(sql)) throw new Error('Unresolved SQL template field');
  return sql;
}

// Only generated case metadata/SQL are stored here. Database results belong in
// approved restricted encrypted operator storage, never in the repository.
export async function saveNewCase(record, root = CASE_ROOT) {
  validId(record.case_id);
  const directory = join(root, record.case_id);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, 'case.json');
  await writeFile(path, JSON.stringify(record, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return path;
}

export async function prepareCase(id, mode) {
  validId(id);
  const directory = join(CASE_ROOT, id);
  const record = JSON.parse(await readFile(join(directory, 'case.json'), 'utf8'));
  if (record.case_id !== id) throw new Error('Case directory and record do not match');
  const sql = await buildReviewSql(record, mode);
  const path = join(directory, `${mode}-${Date.now()}-${randomUUID()}.sql`);
  await writeFile(path, sql, { flag: 'wx', mode: 0o600 });
  return path;
}
