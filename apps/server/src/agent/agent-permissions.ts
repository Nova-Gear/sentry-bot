/**
 * Penegakan permissions agent kustom.
 *
 * OpenCode memakai aturan berurutan `{action, resource, effect}` dengan wildcard
 * dan **aturan terakhir yang menang**. Karena tool agent berjalan di dalam
 * proses hermes (tidak bisa dicegat per panggilan), penegakan dilakukan dengan
 * membatasi **toolset** yang diberikan ke sesi:
 *
 *   action `edit`/`read`/`glob`/`grep` -> toolset `file`
 *   action `shell`                     -> toolset `terminal`
 *   action `webfetch`/`websearch`      -> toolset `web`
 *   action `skill`                     -> toolset `skills`
 *   action `browser`                   -> toolset `browser`
 *
 * `effect: deny` membuang toolset terkait; `allow`/`ask` membiarkannya (ask
 * ditangani lapisan approval hermes). Resource bertanda bintang (`*`) berarti
 * berlaku untuk semua; resource spesifik belum dipetakan ke motong per-path
 * karena toolset tidak mengenal path — dicatat sebagai batasan.
 */
import type { AgentPermission, PermissionEffect } from './types/agent-permission.ts';

/** Peta action OpenCode -> toolset hermes. */
const ACTION_TO_TOOLSET: Record<string, string> = {
  edit: 'file',
  write: 'file',
  patch: 'file',
  read: 'file',
  glob: 'file',
  grep: 'file',
  shell: 'terminal',
  webfetch: 'web',
  websearch: 'web',
  skill: 'skill',
  skills: 'skills',
  browser: 'browser',
  todo: 'todo',
};

/** Semua toolset yang mungkin dikendalikan (untuk reset eksplisit). */
export const TOOLSET_TERKENDALI = [
  'file',
  'terminal',
  'web',
  'skills',
  'browser',
  'todo',
] as const;

/** Cocokkan pola wildcard sederhana (`*`) terhadap nilai. */
function cocok(pola: string, nilai: string): boolean {
  if (pola === '*') return true;
  const esc = pola.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${esc}$`).test(nilai);
}

export interface HasilPermissions {
  /** Toolset yang harus dimatikan (deny). */
  readonly dilarang: readonly string[];
  /** Pesan untuk user/agent, mis. alasan pembatasan. */
  readonly catatan: readonly string[];
}

/**
 * Hitung toolset yang dilarang dari daftar permissions agent.
 *
 * Aturan diterapkan berurutan; aturan **terakhir** yang cocok menentukan efek
 * (sama seperti OpenCode).
 *
 * PENTING — batasan hermes: baca & tulis berada di satu toolset (`file`).
 * Menghapus `file` karena `deny edit` ikut mematikan kemampuan MEMBACA, yang
 * membuat subagent tidak berguna. Karena itu `deny edit` TIDAK menghapus toolset
 * `file`; larangannya ditegaskan lewat instruksi (agent dilarang menulis) —
 * sedangkan `deny read` tetap menghapus `file` sepenuhnya.
 */
export function toolsetDariPermissions(
  permissions: readonly AgentPermission[],
): HasilPermissions {
  // Status akhir per toolset: 'deny' bila aturan terakhir untuk itu = deny.
  const status = new Map<string, 'allow' | 'ask' | 'deny'>();
  const catatan: string[] = [];

  for (const p of permissions) {
    const toolset = ACTION_TO_TOOLSET[p.action];
    if (toolset === undefined) {
      // action `*` berlaku untuk semua toolset yang dikendalikan.
      if (p.action === '*') {
        for (const t of TOOLSET_TERKENDALI) {
          status.set(t, p.effect);
        }
        if (p.effect === 'deny') {
          catatan.push('semua tool dibatasi oleh agent');
        }
      }
      continue;
    }
    if (!cocok(p.resource, '*') && p.resource !== '*') {
      // Resource spesifik (path/command) belum bisa ditegakkan per-panggilan.
      catatan.push(
        `aturan "${p.action}" untuk "${p.resource}" belum dibatasi per-path; hanya berlaku umum`,
      );
    }
    status.set(toolset, p.effect);
  }

  // Kumpulan action yang di-deny, untuk keputusan khusus toolset `file`.
  const actionDilarang = new Set(
    permissions.filter((p) => p.effect === 'deny').map((p) => p.action),
  );
  const hanyaTulisDilarang =
    status.get('file') === 'deny' &&
    (actionDilarang.has('edit') || actionDilarang.has('write') || actionDilarang.has('patch')) &&
    !actionDilarang.has('read') &&
    !actionDilarang.has('*');

  const dilarang = [...status.entries()]
    .filter(([, efek]) => efek === 'deny')
    .map(([toolset]) => toolset)
    .filter((toolset) => !(toolset === 'file' && hanyaTulisDilarang));

  if (hanyaTulisDilarang) {
    catatan.push(
      'menulis berkas dilarang (alat baca tetap aktif; hermes tidak memisahkan baca/tulis)',
    );
  }

  return { dilarang, catatan };
}

/** Instruksi tambahan agar agent menghormati batasan (lapisan teks). */
export function instruksiPermissions(permissions: readonly AgentPermission[]): string | null {
  const { dilarang, catatan } = toolsetDariPermissions(permissions);
  // Larangan tulis bersifat tegas walau toolset `file` tetap diberikan.
  const laranganTulis = catatan.some((c) => c.startsWith('menulis berkas dilarang'));
  if (dilarang.length === 0 && !laranganTulis) return null;
  const peta: Record<string, string> = {
    file: 'membaca/menulis berkas',
    terminal: 'menjalankan perintah shell',
    web: 'mencari/mengambil konten web',
    skills: 'mengelola skill',
    browser: 'mengendalikan browser',
  };
  const daftar = dilarang.map((t) => peta[t] ?? t).join(', ');
  const bagian: string[] = [];
  if (daftar.length > 0) {
    bagian.push(`kamu TIDAK diizinkan untuk ${daftar} pada sesi ini`);
  }
  if (laranganTulis) {
    bagian.push(
      'kamu BOLEH membaca berkas tetapi DILARANG membuat, mengubah, atau menghapus berkas',
    );
  }
  return (
    `BATASAN AGENT: ${bagian.join('; ')}. ` +
    'Jika tugas memerlukannya, jelaskan bahwa tindakan itu dibatasi oleh konfigurasi agent.'
  );
}
