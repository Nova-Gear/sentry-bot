/**
 * Route penjelajah folder untuk pemilih folder (folder picker).
 *
 * `/api/files` sengaja dibatasi di dalam folder kerja sesi, sehingga tidak bisa
 * dipakai untuk memilih folder proyek baru. Endpoint ini menjelajah disk
 * (khusus direktori, tanpa membaca isi berkas) agar user bisa memilih folder
 * dengan klik, bukan mengetik path — penting untuk pengguna awam.
 */
import { readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { ok } from './respond.ts';

interface FolderEntry {
  readonly name: string;
  readonly path: string;
}

/**
 * Daftar folder pada sebuah path.
 *
 * Tidak ada pintasan karangan: yang ditampilkan hanya folder yang benar-benar
 * ada di disk. Tanpa path, daftar diambil dari folder home pengguna.
 */
function daftarFolder(path: string): readonly FolderEntry[] {
  try {
    return readdirSync(path, { withFileTypes: true })
      .filter((item) => item.isDirectory() && !item.name.startsWith('.'))
      .map((item) => ({ name: item.name, path: join(path, item.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** GET /api/folders?path=... — daftar sub-folder dari sebuah path. */
export function folders(url: URL): Response {
  const raw = url.searchParams.get('path');
  // Tanpa path: langsung tampilkan isi folder home — tanpa label perantara.
  const path = resolve(raw !== null && raw.length > 0 ? raw.replace(/^~(?=$|\/)/, homedir()) : homedir());
  const parent = dirname(path);
  return ok({
    path,
    parent: parent === path ? null : parent,
    entries: daftarFolder(path),
  });
}

/** POST /api/folders — buat folder baru di dalam path induk. */
export async function buatFolder(request: Request): Promise<Response> {
  let body: { parent?: unknown; name?: unknown } = {};
  try {
    body = (await request.json()) as { parent?: unknown; name?: unknown };
  } catch {
    return ok({ ok: false, error: 'Body harus JSON' });
  }
  const parent = typeof body.parent === 'string' ? body.parent : '';
  const nama = typeof body.name === 'string' ? body.name.trim() : '';
  if (parent.length === 0 || nama.length === 0) {
    return ok({ ok: false, error: 'Path induk dan nama folder wajib diisi' });
  }
  if (/[/\\]/.test(nama)) {
    return ok({ ok: false, error: 'Nama folder tidak boleh mengandung / atau \\' });
  }
  try {
    const { mkdirSync } = await import('node:fs');
    const target = join(resolve(parent), nama);
    mkdirSync(target, { recursive: true });
    return ok({ ok: true, path: target });
  } catch (cause) {
    return ok({ ok: false, error: cause instanceof Error ? cause.message : 'Gagal membuat folder' });
  }
}

interface FileHit {
  readonly path: string;
  readonly name: string;
}

/** Cari berkas di dalam folder kerja sesi (untuk penyebutan `@file`). */
function cariBerkas(root: string, kata: string, batas: number): readonly FileHit[] {
  const hasil: FileHit[] = [];
  const tumpukan: string[] = [root];
  const abaikan = new Set([
    'node_modules', '.git', 'dist', 'build', '.next', 'target', '__pycache__',
    // Folder data/vendor di dalam proyek tidak relevan untuk `@file`.
    '.hermes', 'hermes', 'vendor', 'coverage',
  ]);

  while (tumpukan.length > 0 && hasil.length < batas) {
    const dir = tumpukan.pop();
    if (dir === undefined) break;
    let isi: import('node:fs').Dirent[];
    try {
      isi = readdirSync(dir, { withFileTypes: true }) as unknown as import('node:fs').Dirent[];
    } catch {
      continue;
    }
    for (const item of isi) {
      if (hasil.length >= batas) break;
      if (item.name.startsWith('.') && item.name !== '.env.example') continue;
      const penuh = join(dir, item.name);
      if (item.isDirectory()) {
        if (!abaikan.has(item.name)) tumpukan.push(penuh);
        continue;
      }
      const relatif = penuh.slice(root.length + 1);
      if (kata.length === 0 || relatif.toLowerCase().includes(kata.toLowerCase())) {
        hasil.push({ path: relatif, name: item.name });
      }
    }
  }
  // Urutkan: nama berkas cocok lebih dulu, bukan hanya direktori yang cocok,
  // dan berkas test/spec ditaruh belakang agar tidak mendominasi saran.
  const kunci = kata.toLowerCase();
  return [...hasil].sort((a, b) => {
    const skor = (h: FileHit): number => {
      const nama = h.name.toLowerCase();
      const test = /\.(test|spec)\./.test(nama) ? 1 : 0;
      const cocokNama = nama.includes(kunci) ? 0 : 1;
      return cocokNama * 2 + test;
    };
    return skor(a) - skor(b);
  });
}

/** GET /api/files/search?q=&root= — cari berkas untuk `@file`. */
export function cari(url: URL): Response {
  const root = url.searchParams.get('root');
  if (root === null || root.length === 0) {
    return ok({ files: [] as readonly FileHit[] });
  }
  const kata = url.searchParams.get('q') ?? '';
  return ok({ files: cariBerkas(resolve(root), kata, 20) });
}
