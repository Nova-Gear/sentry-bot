/**
 * Snapshot awal file per sesi.
 *
 * Saat file pertama kali dibaca dalam sebuah sesi, isinya disimpan sebagai
 * "before". Diff kemudian membandingkan snapshot itu dengan isi terkini,
 * sehingga file pane bisa menunjukkan apa yang agent ubah sejak sesi dibuka.
 *
 * Dibuat berdasarkan id sesi (uuid yang dibuat sistem), jadi tidak ada input
 * user yang masuk ke nama path.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { dataDir } from '../platform.ts';

const MAX_SNAPSHOTS_PER_SESSION = 200;

/** Id sesi dipakai sebagai nama folder — validasi bentuknya dulu. */
const SESSION_ID_PATTERN = /^[a-zA-Z0-9-]{8,64}$/;

function snapshotDir(sessionId: string): string {
  return join(dataDir(), 'snapshots', sessionId);
}

function snapshotPath(sessionId: string, fileKey: string): string {
  const safe = fileKey.replace(/[/\\]/g, '__').slice(-180);
  return join(snapshotDir(sessionId), `${safe}.snap`);
}

function countSnapshots(dir: string): number {
  try {
    return readdirSync(dir).filter((name) => name.endsWith('.snap')).length;
  } catch {
    return 0;
  }
}

/** Simpan snapshot bila belum ada. Mengembalikan true bila dibuat baru. */
export function ensureSnapshot(sessionId: string, fileKey: string, content: string): boolean {
  if (!SESSION_ID_PATTERN.test(sessionId)) {
    return false;
  }

  const path = snapshotPath(sessionId, fileKey);
  if (existsSync(path)) {
    return false;
  }

  const dir = snapshotDir(sessionId);
  mkdirSync(dir, { recursive: true });

  if (countSnapshots(dir) >= MAX_SNAPSHOTS_PER_SESSION) {
    return false;
  }

  writeFileSync(path, content, 'utf-8');
  return true;
}

/** Baca snapshot awal; null bila tidak pernah dibuat. */
export function readSnapshot(sessionId: string, fileKey: string): string | null {
  if (!SESSION_ID_PATTERN.test(sessionId)) {
    return null;
  }
  const path = snapshotPath(sessionId, fileKey);
  if (!existsSync(path)) {
    return null;
  }
  try {
    return readFileSync(path, 'utf-8');
  } catch {
    return null;
  }
}

/** Hapus seluruh snapshot milik sesi (dipanggil saat sesi dihapus). */
export function clearSnapshots(sessionId: string): void {
  if (!SESSION_ID_PATTERN.test(sessionId)) {
    return;
  }
  rmSync(snapshotDir(sessionId), { recursive: true, force: true });
}
