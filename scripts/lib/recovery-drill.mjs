// For synthetic drills only. Never give this helper a real backup or recovery key.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const buckets = ['provider-profile-images', 'feedback-screenshots'];
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Both disposable stacks use the same origin. Synchronous stop/start blocks
// Node from retiring idle sockets before the first request to the new stack.
/** @param {RequestInit} [init] @returns {RequestInit} */
export function drillRequestOptions(init = {}) {
  const headers = new Headers(init.headers);
  headers.set('connection', 'close');
  return { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(15_000) };
}

const gitOpenSSL = process.platform === 'win32' && process.env.ProgramFiles &&
  join(process.env.ProgramFiles, 'Git', 'mingw64', 'bin', 'openssl.exe');
function openssl(args, input) {
  const executable = gitOpenSSL && existsSync(gitOpenSSL) ? gitOpenSSL : 'openssl';
  const result = spawnSync(executable, args, { input, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) throw new Error('Synthetic archive cryptography failed');
  return result.stdout;
}

// Only the throwaway drill key lives alongside the encrypted copy. A real
// writer must have only a public recipient and never the recovery identity.
export async function withDrillArchive(snapshot, restore) {
  const folder = mkdtempSync(join(tmpdir(), 'myrealhub-drill-'));
  const cert = join(folder, 'recipient.pem');
  const key = join(folder, 'temporary-key.pem');
  const file = join(folder, 'fixture.cms');
  try {
    openssl(['req', '-newkey', 'rsa:3072', '-nodes', '-x509', '-days', '1',
      '-subj', '/CN=synthetic-recovery-drill', '-keyout', key, '-out', cert]);
    const encrypted = openssl(['cms', '-encrypt', '-binary', '-outform', 'DER',
      '-aes-256-gcm', '-recip', cert, '-keyopt', 'rsa_padding_mode:oaep',
      '-keyopt', 'rsa_oaep_md:sha256'], Buffer.from(JSON.stringify(snapshot)));
    const expected = digest(encrypted);
    writeFileSync(file, encrypted, { mode: 0o600, flag: 'wx' });
    return await restore(() => {
      const saved = readFileSync(file);
      if (digest(saved) !== expected) throw new Error('Archive changed');
      const clear = openssl(['cms', '-decrypt', '-binary', '-inform', 'DER',
        '-recip', cert, '-inkey', key], saved);
      return JSON.parse(clear.toString('utf8'));
    }, file);
  } finally {
    for (const name of [file, key, cert]) {
      try { unlinkSync(name); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    rmdirSync(folder);
  }
}

export function part(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new Error('Empty backup component');
  return { length: bytes.length, sha256: digest(bytes), content: bytes.toString('base64') };
}

function decode(part) {
  const bytes = Buffer.from(part.content, 'base64');
  if (!bytes.length || bytes.length !== part.length || digest(bytes) !== part.sha256) {
    throw new Error('Invalid backup component');
  }
  return bytes;
}

export function checkFixture(snapshot, sourceId, expectedPaths, ledger) {
  if (snapshot?.format !== 'myrealhub-synthetic-1' || snapshot.sourceId !== sourceId ||
      !Array.isArray(snapshot.objects) || snapshot.objects.length !== expectedPaths.length ||
      !Array.isArray(ledger?.excluded) || !Array.isArray(ledger?.held)) {
    throw new Error('Missing or mismatched drill evidence');
  }
  const remaining = new Set(expectedPaths);
  const objects = [];
  for (const item of snapshot.objects) {
    const ref = item.bucket + '/' + item.path;
    if (!buckets.includes(item.bucket) || item.type !== 'image/png' || !remaining.delete(ref)) {
      throw new Error('Unexpected or duplicate fixture object');
    }
    const bytes = decode(item.data);
    if (ledger.excluded.includes(ref)) {
      if (ledger.held.includes(ref)) throw new Error('Hold conflict requires review');
      continue;
    }
    objects.push({ bucket: item.bucket, path: item.path, bytes, type: item.type });
  }
  if (remaining.size || [...ledger.held, ...ledger.excluded].some(ref => !expectedPaths.includes(ref))) {
    throw new Error('Incomplete fixture inventory');
  }
  return { database: decode(snapshot.database), objects };
}

export function assertDisposable({ ci, runner, linked, project, url, db, dockerHost, dockerContext }) {
  if (ci !== 'true' || runner !== 'github-hosted' || linked || dockerHost || dockerContext ||
      project !== 'MyRealHub' || url !== 'http://127.0.0.1:54321' ||
      !/^postgres(?:ql)?:\/\/postgres:[^@/]+@127\.0\.0\.1:54322\/postgres$/.test(db)) {
    throw new Error('Recovery drill requires the unlinked disposable GitHub runner');
  }
}
