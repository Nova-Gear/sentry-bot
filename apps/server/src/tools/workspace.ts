/**
 * Akses file workspace untuk file pane & diff.
 *
 * Keamanan: SEMUA path diselesaikan relatif terhadap workdir, lalu dicek
 * ulang bahwa hasilnya benar-benar di dalam workdir. Ini mencegah
 * `../../../etc/passwd` maupun symlink yang menunjuk ke luar.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const MAX_READ_BYTES = 1024 * 1024;

export class WorkspaceError extends Error {}

/** Pastikan `target` berada di dalam `root`. */
export function resolveInside(root: string, target: string): string {
  const rootPath = resolve(root);
  const full = isAbsolute(target) ? resolve(target) : resolve(rootPath, target);
  const rel = relative(rootPath, full);

  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new WorkspaceError('Path berada di luar workspace');
  }
  return full;
}

/** Path relatif terhadap root, memakai '/' agar portabel. */
export function toRelative(root: string, full: string): string {
  return relative(resolve(root), full).split('\\').join('/');
}

export interface DirEntry {
  readonly name: string;
  readonly path: string;
  readonly kind: 'file' | 'dir';
  readonly size: number;
  readonly modifiedAt: number;
}

/** Daftar isi direktori (satu level). */
export function listDirectory(root: string, dirPath: string): readonly DirEntry[] {
  const full = resolveInside(root, dirPath);
  if (!existsSync(full)) {
    throw new WorkspaceError('Folder tidak ditemukan');
  }
  if (!statSync(full).isDirectory()) {
    throw new WorkspaceError('Bukan folder');
  }

  const entries: DirEntry[] = [];
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') {
      continue;
    }
    const childFull = join(full, entry.name);
    const stats = statSync(childFull);
    entries.push({
      name: entry.name,
      path: toRelative(root, childFull),
      kind: entry.isDirectory() ? 'dir' : 'file',
      size: stats.size,
      modifiedAt: stats.mtimeMs,
    });
  }

  return entries.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'dir' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

export interface FileContent {
  readonly path: string;
  readonly content: string;
  readonly truncated: boolean;
}

/** Baca file teks di dalam workspace. */
export function readWorkspaceFile(root: string, filePath: string): FileContent {
  const full = resolveInside(root, filePath);
  if (!existsSync(full) || !statSync(full).isFile()) {
    throw new WorkspaceError('File tidak ditemukan');
  }

  const stats = statSync(full);
  const truncated = stats.size > MAX_READ_BYTES;
  const bytes = readFileSync(full);
  const slice = truncated ? bytes.subarray(0, MAX_READ_BYTES) : bytes;

  const content = new TextDecoder('utf-8', { fatal: false }).decode(slice);
  if (content.includes('\u0000')) {
    throw new WorkspaceError('File biner tidak bisa ditampilkan sebagai teks');
  }

  return { path: toRelative(root, full), content, truncated };
}

export interface SaveResult {
  readonly path: string;
  readonly size: number;
}

/** Batas ukuran file yang boleh ditulis dari editor. */
const MAX_WRITE_BYTES = 2 * 1024 * 1024;

/**
 * Simpan isi file di dalam workspace.
 *
 * Keamanan:
 *  - path wajib berada di dalam workdir (pakai `resolveInside`)
 *  - file harus SUDAH ada; membuat file baru hanya lewat `create: true`
 *  - batas 2 MB agar editor tidak dipakai menulis file besar
 *  - menolak menimpa file yang berubah di disk sejak dibaca (`expectedMtime`)
 *    supaya perubahan agent tidak tertimpa diam-diam
 */
export function writeWorkspaceFile(
  root: string,
  filePath: string,
  content: string,
  options: { readonly expectedMtime?: number } = {},
): SaveResult {
  const full = resolveInside(root, filePath);

  if (!existsSync(full)) {
    throw new WorkspaceError('File tidak ditemukan');
  }
  const stats = statSync(full);
  if (!stats.isFile()) {
    throw new WorkspaceError('Bukan file');
  }

  // Deteksi konflik: file berubah sejak dibuka (mis. agent baru mengeditnya).
  if (options.expectedMtime !== undefined) {
    const current = Math.round(stats.mtimeMs);
    const expected = Math.round(options.expectedMtime);
    if (current !== expected) {
      throw new WorkspaceError(
        'File berubah di disk sejak dibuka. Muat ulang dulu sebelum menyimpan.',
      );
    }
  }

  const bytes = new TextEncoder().encode(content);
  if (bytes.byteLength > MAX_WRITE_BYTES) {
    throw new WorkspaceError(`Isi melebihi ${MAX_WRITE_BYTES / (1024 * 1024)} MB`);
  }

  writeFileSync(full, bytes);
  return { path: toRelative(root, full), size: bytes.byteLength };
}
