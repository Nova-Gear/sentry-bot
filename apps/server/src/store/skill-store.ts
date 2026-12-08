/**
 * Skills — mengikuti format OpenCode.
 *
 * Satu skill = folder berisi `SKILL.md` (atau berkas `<nama>.md`) dengan
 * frontmatter:
 *
 * ```md
 * ---
 * name: review-api
 * description: Tinjau endpoint API untuk keamanan dan konsistensi
 * ---
 * Instruksi lengkap skill…
 * ```
 *
 * Lokasi yang dibaca:
 *  - `<data>/skills/<folder>/SKILL.md`   (milik aplikasi)
 *  - `<data>/skills/<nama>.md`           (berkas tunggal)
 *  - `<workdir>/.sentry/skills/...`      (per proyek, menimpa global)
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { dataDir } from '../platform.ts';

export interface Skill {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** Isi instruksi (tanpa frontmatter). */
  readonly body: string;
  readonly source: 'global' | 'project';
  readonly path: string;
}

export function skillsDir(): string {
  return join(dataDir(), 'skills');
}

function skillsDirProyek(workdir: string | null): string | null {
  if (workdir === null || workdir.length === 0) return null;
  return join(workdir, '.sentry', 'skills');
}

/** Urai frontmatter `---` (hanya name/description yang dipakai). */
function parseSkill(teks: string): { name: string | null; description: string | null; body: string } {
  const cocok = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(teks);
  if (cocok === null) {
    return { name: null, description: null, body: teks.trim() };
  }
  const blok = cocok[1] ?? '';
  const body = (cocok[2] ?? '').trim();
  let name: string | null = null;
  let description: string | null = null;
  for (const baris of blok.split('\n')) {
    const kv = /^(name|description):\s*(.*)$/.exec(baris.trim());
    if (kv === null) continue;
    const nilai = (kv[2] ?? '').trim().replace(/^["']|["']$/g, '');
    if (kv[1] === 'name') name = nilai;
    else description = nilai;
  }
  return { name, description, body };
}

function bacaSkill(path: string, idFallback: string, source: 'global' | 'project'): Skill | null {
  let teks: string;
  try {
    teks = readFileSync(path, 'utf-8');
  } catch {
    return null;
  }
  const { name, description, body } = parseSkill(teks);
  const id = name ?? idFallback;
  return {
    id,
    name: id,
    description: description ?? '',
    body,
    source,
    path,
  };
}

function bacaFolder(dir: string, source: 'global' | 'project'): readonly Skill[] {
  if (!existsSync(dir)) return [];
  const hasil: Skill[] = [];
  for (const nama of readdirSync(dir)) {
    const penuh = join(dir, nama);
    try {
      if (statSync(penuh).isDirectory()) {
        // Bentuk OpenCode: <folder>/SKILL.md
        const sk = join(penuh, 'SKILL.md');
        if (existsSync(sk)) {
          const s = bacaSkill(sk, nama, source);
          if (s !== null) hasil.push(s);
        }
        continue;
      }
      if (nama.endsWith('.md')) {
        const s = bacaSkill(penuh, nama.replace(/\.md$/, ''), source);
        if (s !== null) hasil.push(s);
      }
    } catch {
      continue;
    }
  }
  return hasil;
}

/** Semua skill (global + proyek; proyek menimpa global dengan id sama). */
export function listSkills(workdir: string | null): readonly Skill[] {
  const global = bacaFolder(skillsDir(), 'global');
  const dirProyek = skillsDirProyek(workdir);
  const proyek = dirProyek === null ? [] : bacaFolder(dirProyek, 'project');
  const peta = new Map<string, Skill>();
  for (const s of global) peta.set(s.id, s);
  for (const s of proyek) peta.set(s.id, s);
  return [...peta.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Ambil satu skill berdasarkan id. */
export function getSkill(id: string, workdir: string | null): Skill | null {
  return listSkills(workdir).find((s) => s.id === id) ?? null;
}

/** Tulis skill global sebagai `<data>/skills/<id>/SKILL.md` (format OpenCode). */
export function simpanSkill(input: {
  id: string;
  description: string;
  body: string;
}): string {
  const idAman = input.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  if (idAman.length === 0) {
    throw new Error('Nama skill tidak valid');
  }
  const dir = join(skillsDir(), idAman);
  mkdirSync(dir, { recursive: true });
  const isi = [
    '---',
    `name: ${idAman}`,
    `description: ${input.description}`,
    '---',
    '',
    input.body.trim(),
    '',
  ].join('\n');
  const path = join(dir, 'SKILL.md');
  writeFileSync(path, isi, 'utf-8');
  return path;
}

/** Hapus skill global (folder atau berkas). */
export function hapusSkill(id: string): boolean {
  const idAman = id.replace(/[^a-zA-Z0-9_-]/g, '-');
  const folder = join(skillsDir(), idAman);
  const berkas = join(skillsDir(), `${idAman}.md`);
  if (existsSync(folder)) {
    const { rmSync } = require('node:fs') as typeof import('node:fs');
    rmSync(folder, { recursive: true, force: true });
    return true;
  }
  if (existsSync(berkas)) {
    unlinkSync(berkas);
    return true;
  }
  return false;
}

/**
 * Instruksi untuk menggabungkan skill ke system prompt sesi.
 *
 * Beberapa skill digabung dengan pemisah jelas agar model tahu batas tiap skill.
 */
export function instruksiSkills(ids: readonly string[], workdir: string | null): string | null {
  if (ids.length === 0) return null;
  const semua = listSkills(workdir);
  const dipilih = ids
    .map((id) => semua.find((s) => s.id === id))
    .filter((s): s is Skill => s !== undefined);
  if (dipilih.length === 0) return null;
  const bagian = dipilih.map((s) => `### Skill: ${s.name}\n${s.body}`);
  return `SKILL AKTIF — ikuti instruksi berikut:\n\n${bagian.join('\n\n')}`;
}
