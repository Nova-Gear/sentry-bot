/**
 * Plugins — perluasan perilaku sesi tanpa menjalankan kode asing.
 *
 * OpenCode memuat plugin sebagai modul TypeScript/JavaScript dan menjalankannya
 * di dalam proses server. Itu berarti plugin pihak ketiga mendapat akses penuh ke
 * mesin pengguna. Sentry Bot sengaja TIDAK meniru model eksekusi itu: berkas
 * plugin di sini bersifat **deklaratif** — ia hanya menambah instruksi dan/atau
 * toolset, sehingga tidak ada kode asing yang berjalan.
 *
 * Format (`.md` dengan frontmatter):
 *
 * ```md
 * ---
 * name: git-helper
 * description: Bantuan perintah git harian
 * toolsets: file,terminal
 * ---
 * Saat menjawab pertanyaan git, tunjukkan perintah yang aman lebih dulu.
 * ```
 *
 * Lokasi:
 *  - `<data>/plugins/<nama>.md`         (global)
 *  - `<workdir>/.sentry/plugins/<nama>.md` (proyek, menimpa global)
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { dataDir } from '../platform.ts';

/** Toolset hermes yang boleh ditambahkan plugin. */
export const TOOLSET_PLUGIN_VALID = ['file', 'terminal', 'web', 'skills', 'browser', 'todo'] as const;

export interface Plugin {
  readonly id: string;
  readonly description: string;
  /** Toolset tambahan yang diaktifkan plugin. */
  readonly toolsets: readonly string[];
  /** Instruksi tambahan dari plugin. */
  readonly body: string;
  readonly source: 'global' | 'project';
  readonly path: string;
}

export function pluginsDir(): string {
  return join(dataDir(), 'plugins');
}

function pluginsDirProyek(workdir: string | null): string | null {
  if (workdir === null || workdir.length === 0) return null;
  return join(workdir, '.sentry', 'plugins');
}

function parsePlugin(teks: string): {
  name: string | null;
  description: string | null;
  toolsets: readonly string[];
  body: string;
} {
  const cocok = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(teks);
  if (cocok === null) {
    return { name: null, description: null, toolsets: [], body: teks.trim() };
  }
  const blok = cocok[1] ?? '';
  const body = (cocok[2] ?? '').trim();
  let name: string | null = null;
  let description: string | null = null;
  let toolsets: readonly string[] = [];
  for (const baris of blok.split('\n')) {
    const kv = /^([a-zA-Z_]+):\s*(.*)$/.exec(baris.trim());
    if (kv === null) continue;
    const nilai = (kv[2] ?? '').trim().replace(/^["']|["']$/g, '');
    if (kv[1] === 'name') name = nilai;
    else if (kv[1] === 'description') description = nilai;
    else if (kv[1] === 'toolsets') {
      toolsets = nilai
        .split(',')
        .map((t) => t.trim())
        .filter((t) => (TOOLSET_PLUGIN_VALID as readonly string[]).includes(t));
    }
  }
  return { name, description, toolsets, body };
}

function bacaFolder(dir: string, source: 'global' | 'project'): readonly Plugin[] {
  if (!existsSync(dir)) return [];
  const hasil: Plugin[] = [];
  for (const nama of readdirSync(dir)) {
    if (!nama.endsWith('.md')) continue;
    const path = join(dir, nama);
    let teks: string;
    try {
      teks = readFileSync(path, 'utf-8');
    } catch {
      continue;
    }
    const p = parsePlugin(teks);
    hasil.push({
      id: p.name ?? nama.replace(/\.md$/, ''),
      description: p.description ?? '',
      toolsets: p.toolsets,
      body: p.body,
      source,
      path,
    });
  }
  return hasil;
}

/** Semua plugin (global + proyek; proyek menimpa global dengan id sama). */
export function listPlugins(workdir: string | null): readonly Plugin[] {
  const peta = new Map<string, Plugin>();
  for (const p of bacaFolder(pluginsDir(), 'global')) peta.set(p.id, p);
  const dirProyek = pluginsDirProyek(workdir);
  if (dirProyek !== null) {
    for (const p of bacaFolder(dirProyek, 'project')) peta.set(p.id, p);
  }
  return [...peta.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** Buat/ganti plugin global. */
export function simpanPlugin(input: {
  id: string;
  description: string;
  toolsets: readonly string[];
  body: string;
}): string {
  const idAman = input.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  if (idAman.length === 0) throw new Error('Nama plugin tidak valid');
  const dir = pluginsDir();
  mkdirSync(dir, { recursive: true });
  const toolsets = input.toolsets.filter((t) =>
    (TOOLSET_PLUGIN_VALID as readonly string[]).includes(t),
  );
  const baris = [
    '---',
    `name: ${idAman}`,
    ...(input.description.length > 0 ? [`description: ${input.description}`] : []),
    ...(toolsets.length > 0 ? [`toolsets: ${toolsets.join(',')}`] : []),
    '---',
    '',
    input.body.trim(),
    '',
  ];
  const path = join(dir, `${idAman}.md`);
  writeFileSync(path, baris.join('\n'), 'utf-8');
  return path;
}

/** Hapus plugin global. */
export function hapusPlugin(id: string): boolean {
  const path = join(pluginsDir(), `${id.replace(/[^a-zA-Z0-9_-]/g, '-')}.md`);
  if (!existsSync(path)) return false;
  unlinkSync(path);
  return true;
}

/** Gabungkan instruksi plugin yang aktif menjadi satu blok system prompt. */
export function instruksiPlugins(ids: readonly string[], workdir: string | null): string | null {
  if (ids.length === 0) return null;
  const semua = listPlugins(workdir);
  const dipilih = ids
    .map((id) => semua.find((p) => p.id === id))
    .filter((p): p is Plugin => p !== undefined && p.body.length > 0);
  if (dipilih.length === 0) return null;
  return `PLUGIN AKTIF:\n\n${dipilih.map((p) => `### ${p.id}\n${p.body}`).join('\n\n')}`;
}

/** Toolset tambahan yang diminta plugin-plugin aktif. */
export function toolsetPlugins(ids: readonly string[], workdir: string | null): readonly string[] {
  if (ids.length === 0) return [];
  const semua = listPlugins(workdir);
  const set = new Set<string>();
  for (const id of ids) {
    const p = semua.find((x) => x.id === id);
    if (p !== undefined) for (const t of p.toolsets) set.add(t);
  }
  return [...set];
}
