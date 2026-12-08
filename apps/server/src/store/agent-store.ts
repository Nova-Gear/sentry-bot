/**
 * Agent kustom — mengikuti format OpenCode.
 *
 * Satu agent = berkas Markdown dengan frontmatter YAML:
 *
 * ```md
 * ---
 * description: Review perubahan tanpa mengubah berkas
 * mode: subagent
 * model: deepseek/deepseek-v4-pro
 * permissions:
 *   - action: edit
 *     resource: "*"
 *     effect: deny
 * ---
 * Tinjau diff saat ini. Laporkan temuan berurutan menurut tingkat bahaya.
 * ```
 *
 * Lokasi yang dibaca:
 *  - `<data>/agents/*.md`          (agent milik aplikasi, global)
 *  - `<workdir>/.sentry/agents/*.md` (agent per proyek)
 *
 * Agent proyek menimpa agent global dengan id sama, sama seperti OpenCode.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { dataDir } from '../platform.ts';

export type AgentModeCustom = 'primary' | 'subagent' | 'all';
export type PermissionEffect = 'allow' | 'ask' | 'deny';

export interface AgentPermission {
  readonly action: string;
  readonly resource: string;
  readonly effect: PermissionEffect;
}

export interface CustomAgent {
  /** Id unik (dari nama berkas atau frontmatter `name`). */
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly mode: AgentModeCustom;
  readonly model: string | null;
  /** Badan Markdown = system prompt. */
  readonly system: string;
  readonly permissions: readonly AgentPermission[];
  /** Asal definisi, untuk pesan ke user. */
  readonly source: 'global' | 'project';
  readonly path: string;
}

export function agentsDir(): string {
  return join(dataDir(), 'agents');
}

function agentsDirProyek(workdir: string | null): string | null {
  if (workdir === null || workdir.length === 0) return null;
  return join(workdir, '.sentry', 'agents');
}

/** Urai frontmatter `---` sederhana (kunci: nilai, daftar, dan maps). */
function parseFrontmatter(teks: string): { meta: Record<string, unknown>; body: string } {
  const cocok = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(teks);
  if (cocok === null) {
    return { meta: {}, body: teks };
  }
  const blok = cocok[1] ?? '';
  const body = cocok[2] ?? '';
  const meta: Record<string, unknown> = {};

  let kunciList: string | null = null;
  let itemList: Record<string, unknown> | null = null;

  for (const baris of blok.split('\n')) {
    if (baris.trim().length === 0 || baris.trim().startsWith('#')) continue;
    const indent = baris.length - baris.trimStart().length;
    const isi = baris.trim();

    // Item daftar permissions
    if (isi.startsWith('- ')) {
      const pasangan = /^-\s+([a-zA-Z_]+):\s*(.*)$/.exec(isi);
      if (kunciList !== null && pasangan !== null) {
        itemList = { [pasangan[1] as string]: pasangan[2]?.trim() };
        const daftar = (meta[kunciList] as unknown[]) ?? [];
        daftar.push(itemList);
        meta[kunciList] = daftar;
      }
      continue;
    }
    // Lanjutan map di dalam item daftar
    if (indent > 0 && itemList !== null) {
      const pasangan = /^([a-zA-Z_]+):\s*(.*)$/.exec(isi);
      if (pasangan !== null) {
        itemList[pasangan[1] as string] = pasangan[2]?.trim();
      }
      continue;
    }
    const kv = /^([a-zA-Z_]+):\s*(.*)$/.exec(isi);
    if (kv !== null) {
      const kunci = kv[1] as string;
      const nilai = (kv[2] ?? '').trim().replace(/^["']|["']$/g, '');
      if (nilai.length === 0) {
        meta[kunci] = [];
        kunciList = kunci;
        itemList = null;
      } else {
        meta[kunci] = nilai;
        kunciList = null;
        itemList = null;
      }
    }
  }
  return { meta, body };
}

function normalisasiMode(nilai: unknown): AgentModeCustom {
  return nilai === 'subagent' || nilai === 'all' ? nilai : 'primary';
}

function normalisasiPermissions(nilai: unknown): readonly AgentPermission[] {
  if (!Array.isArray(nilai)) return [];
  return nilai
    .map((item) => {
      const o = item as Record<string, unknown>;
      const effect = o['effect'];
      if (
        typeof o['action'] !== 'string' ||
        typeof o['resource'] !== 'string' ||
        (effect !== 'allow' && effect !== 'ask' && effect !== 'deny')
      ) {
        return null;
      }
      return { action: o['action'], resource: o['resource'], effect };
    })
    .filter((x): x is AgentPermission => x !== null);
}

function bacaFolder(dir: string, source: 'global' | 'project'): readonly CustomAgent[] {
  if (!existsSync(dir)) return [];
  const hasil: CustomAgent[] = [];
  for (const nama of readdirSync(dir)) {
    if (!nama.endsWith('.md')) continue;
    const path = join(dir, nama);
    let teks: string;
    try {
      teks = readFileSync(path, 'utf-8');
    } catch {
      continue;
    }
    const { meta, body } = parseFrontmatter(teks);
    const idMentah = typeof meta['name'] === 'string' && meta['name'].length > 0
      ? (meta['name'] as string)
      : nama.replace(/\.md$/, '');
    hasil.push({
      id: idMentah,
      name: idMentah,
      description: typeof meta['description'] === 'string' ? meta['description'] : '',
      mode: normalisasiMode(meta['mode']),
      model: typeof meta['model'] === 'string' && meta['model'].length > 0 ? meta['model'] : null,
      system: body.trim(),
      permissions: normalisasiPermissions(meta['permissions']),
      source,
      path,
    });
  }
  return hasil;
}

/** Semua agent (global + proyek; proyek menimpa global dengan id sama). */
export function listAgents(workdir: string | null): readonly CustomAgent[] {
  const global = bacaFolder(agentsDir(), 'global');
  const dirProyek = agentsDirProyek(workdir);
  const proyek = dirProyek === null ? [] : bacaFolder(dirProyek, 'project');

  const peta = new Map<string, CustomAgent>();
  for (const a of global) peta.set(a.id, a);
  for (const a of proyek) peta.set(a.id, a);
  return [...peta.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Ambil satu agent berdasarkan id. */
export function getAgent(id: string, workdir: string | null): CustomAgent | null {
  return listAgents(workdir).find((a) => a.id === id) ?? null;
}

/** Tulis agent baru sebagai berkas `.md` (format OpenCode). */
export function simpanAgent(input: {
  id: string;
  description: string;
  mode: AgentModeCustom;
  model: string | null;
  system: string;
  permissions: readonly AgentPermission[];
}): string {
  const idAman = input.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  if (idAman.length === 0) {
    throw new Error('Nama agent tidak valid');
  }
  const dir = agentsDir();
  mkdirSync(dir, { recursive: true });

  const baris: string[] = ['---'];
  if (input.description.length > 0) baris.push(`description: ${input.description}`);
  baris.push(`mode: ${input.mode}`);
  if (input.model !== null && input.model.length > 0) baris.push(`model: ${input.model}`);
  if (input.permissions.length > 0) {
    baris.push('permissions:');
    for (const p of input.permissions) {
      baris.push(`  - action: ${p.action}`);
      baris.push(`    resource: ${p.resource}`);
      baris.push(`    effect: ${p.effect}`);
    }
  }
  baris.push('---', '', input.system.trim(), '');

  const path = join(dir, `${idAman}.md`);
  writeFileSync(path, baris.join('\n'), 'utf-8');
  return path;
}

/** Hapus agent global berdasarkan id. */
export function hapusAgent(id: string): boolean {
  const path = join(agentsDir(), `${id.replace(/[^a-zA-Z0-9_-]/g, '-')}.md`);
  if (!existsSync(path)) return false;
  const { unlinkSync } = require('node:fs') as typeof import('node:fs');
  unlinkSync(path);
  return true;
}
