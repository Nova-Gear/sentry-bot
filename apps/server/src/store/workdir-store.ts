/**
 * Workdir (folder kerja) per sesi.
 *
 * Agent, terminal, dan file pane bekerja relatif terhadap folder ini.
 * Disimpan di file sesi agar sesi lama kembali ke folder yang sama.
 * Bila sesi belum punya workdir, dipakai default dari config.
 */
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

import { loadConfig } from './config-store.ts';
import { getSession, saveSession } from './session-store.ts';

export class WorkdirError extends Error {}

/** Validasi bahwa path benar-benar ada dan berupa folder. */
/**
 * Pastikan folder ada; buat bila belum.
 *
 * Dipakai dialog "Chat baru": user sering mengetik folder yang belum dibuat.
 * Dulu permintaan set folder ditolak (`Folder tidak ditemukan`), errornya
 * ditelan, chat terbuat tanpa folder, lalu agent menulis ke folder home.
 */
export function siapkanWorkdir(path: string): string {
  if (path.trim().length === 0) {
    throw new WorkdirError('Path folder kosong');
  }
  const full = resolve(path);
  if (existsSync(full) && !statSync(full).isDirectory()) {
    throw new WorkdirError('Path menunjuk berkas, bukan folder');
  }
  mkdirSync(full, { recursive: true });
  return full;
}

export function validateWorkdir(path: string): string {
  if (path.trim().length === 0) {
    throw new WorkdirError('Path folder kosong');
  }
  const full = resolve(path);
  if (!existsSync(full)) {
    throw new WorkdirError('Folder tidak ditemukan');
  }
  if (!statSync(full).isDirectory()) {
    throw new WorkdirError('Path bukan folder');
  }
  return full;
}

/** Workdir efektif untuk sebuah sesi. */
export function workdirFor(sessionId: string | null): string {
  if (sessionId !== null) {
    const session = getSession(sessionId);
    if (session?.workdir !== undefined && session.workdir.length > 0) {
      return session.workdir;
    }
  }
  return loadConfig().workdir;
}

/** Simpan workdir baru untuk sesi. */
export function setWorkdirFor(sessionId: string, path: string): string {
  const full = validateWorkdir(path);
  const session = getSession(sessionId);
  if (session === null) {
    throw new WorkdirError('Sesi tidak ditemukan');
  }
  // Folder kerja hanya boleh ditetapkan pada chat yang belum berjalan.
  // Mengubahnya di tengah percakapan berarti agent bisa menulis/membaca folder
  // lain sementara konteks percakapan masih menunjuk proyek sebelumnya —
  // berisiko salah file. Pola harness: folder dipilih saat sesi dimulai.
  if (session.messages.length > 0 && (session.workdir ?? '') !== full) {
    throw new WorkdirError(
      'Folder kerja tidak bisa diubah setelah chat berjalan. Buat chat baru untuk folder lain.',
    );
  }
  saveSession({ ...session, workdir: full });
  return full;
}
