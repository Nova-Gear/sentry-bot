/**
 * Penyimpanan lampiran.
 *
 * File disimpan di `<data>/uploads/<sessionId>/<uuid>-<namaAman>`.
 * Nama asli di-sanitasi supaya tidak bisa keluar dari folder lewat `../`,
 * dan tipe yang diizinkan dibatasi untuk mencegah eksekusi tak sengaja.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

import { dataDir } from '../platform.ts';

const MAX_BYTES = 25 * 1024 * 1024;

/** Ekstensi yang diterima. Teks, gambar, dan dokumen umum. */
const ALLOWED_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.json',
  '.yaml',
  '.yml',
  '.csv',
  '.log',
  '.xml',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.sh',
  '.zsh',
  '.ps1',
  '.sql',
  '.html',
  '.css',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.pdf',
  '.docx',
  '.xlsx',
  '.pptx',
  '.zip',
  '.tar',
  '.gz',
]);

export interface StoredAttachment {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly path: string;
}

export function uploadsRoot(): string {
  return join(dataDir(), 'uploads');
}

/** Buang komponen path (POSIX maupun Windows) dan karakter kontrol dari nama file. */
export function safeName(name: string): string {
  // `basename` hanya mengenal separator OS-nya sendiri. File bisa datang dari
  // Windows ke macOS (atau sebaliknya), jadi kedua separator ditangani.
  const unified = name.replace(/\\/g, '/');
  // Buang karakter kontrol (0x00–0x1F dan DEL) per karakter, tanpa regex,
  // agar tidak memicu aturan regex karakter-kontrol.
  const base = Array.from(basename(unified))
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code > 0x1f && code !== 0x7f;
    })
    .join('')
    .trim();
  return base.length > 0 ? base : 'file';
}

export function isAllowedExtension(name: string): boolean {
  return ALLOWED_EXTENSIONS.has(extname(name).toLowerCase());
}

export class AttachmentError extends Error {}

export function storeAttachment(
  sessionId: string,
  originalName: string,
  bytes: Uint8Array,
): StoredAttachment {
  if (bytes.byteLength === 0) {
    throw new AttachmentError('File kosong');
  }
  if (bytes.byteLength > MAX_BYTES) {
    throw new AttachmentError(`Ukuran file melebihi ${MAX_BYTES / (1024 * 1024)} MB`);
  }

  const name = safeName(originalName);
  if (!isAllowedExtension(name)) {
    throw new AttachmentError(`Tipe file "${extname(name) || 'tanpa ekstensi'}" tidak didukung`);
  }

  const dir = join(uploadsRoot(), sessionId);
  mkdirSync(dir, { recursive: true });

  const id = crypto.randomUUID();
  const path = join(dir, `${id}-${name}`);
  writeFileSync(path, bytes);

  return { id, name, size: bytes.byteLength, path };
}
