/**
 * Subagent — menjalankan agent `mode: subagent` sebagai sesi anak terpisah.
 *
 * Seperti OpenCode: subagent punya konteks sendiri (tidak membawa riwayat obrolan
 * induk), menerima tugas dalam bentuk teks, mengembalikan laporan tertulis, dan
 * berjalan di folder yang sama dengan induk kecuali ditentukan lain.
 *
 * Bedanya di sini: subagent yang kita buat **tidak** memakai `delegate_task`
 * milik hermes (itu subagent internal hermes). Kita menjalankan satu proses
 * `hermes chat` sendiri dengan prompt gabungan (system agent + tugas), sehingga
 * system prompt agent kustom dan permissions-nya ikut berlaku.
 */
import { randomUUID } from 'node:crypto';

import { runViaCli } from './agent-cli.ts';
import { toolsetDariPermissions } from './agent-permissions.ts';
import type { CustomAgent } from '../store/agent-store.ts';
import { loadConfig } from '../store/config-store.ts';
import { getSession, saveSession } from '../store/session-store.ts';

/** Buang pengulangan penuh di akhir teks (mis. "AB" untuk teks "AABB"). */
function rapikanDobel(teks: string): string {
  const n = teks.length;
  if (n < 20) return teks;
  for (let ukuran = Math.floor(n / 2); ukuran >= 10; ukuran -= 1) {
    const kiri = teks.slice(n - ukuran * 2, n - ukuran);
    const kanan = teks.slice(n - ukuran);
    if (kiri === kanan) {
      return teks.slice(0, n - ukuran).trim();
    }
  }
  return teks;
}

export interface HasilSubagent {
  readonly runId: string;
  readonly agentId: string;
  readonly sukses: boolean;
  readonly hasil: string;
  readonly durasiMs: number;
  /** Pesan error bila gagal. */
  readonly error?: string;
}

export interface OpsiSubagent {
  /** Agent yang dijalankan; wajib `mode: subagent` atau `all`. */
  readonly agent: CustomAgent;
  /** Instruksi tugas untuk subagent. */
  readonly tugas: string;
  /** Folder kerja (mewarisi folder induk bila kosong). */
  readonly workdir: string;
  /** Dipanggil untuk memantau progres teks. */
  readonly onDelta?: (delta: string) => void;
}

/** Jalankan subagent dan kembalikan laporannya. Tidak pernah melempar. */
export async function jalankanSubagent(opsi: OpsiSubagent): Promise<HasilSubagent> {
  const mulai = Date.now();
  const runId = `sub_${randomUUID()}`;

  // Hanya agent bertipe subagent/all yang boleh dipanggil sebagai subagent.
  if (opsi.agent.mode === 'primary') {
    return {
      runId,
      agentId: opsi.agent.id,
      sukses: false,
      hasil: '',
      durasiMs: 0,
      error: `Agent "${opsi.agent.id}" bermode primary; subagent memerlukan mode subagent atau all.`,
    };
  }

  const config = loadConfig();
  const { dilarang } = toolsetDariPermissions(opsi.agent.permissions);

  // System prompt agent + tugas. Dibungkus jelas agar model membedakan keduanya.
  const instructions = [
    opsi.agent.system.length > 0 ? opsi.agent.system : '',
    'Kamu adalah SUBAGENT. Kerjakan tugas berikut secara mandiri lalu berikan laporan ringkas.',
    `--- TUGAS ---\n${opsi.tugas}`,
  ]
    .filter((b) => b.length > 0)
    .join('\n\n');

  try {
    const hasil = await runViaCli({
      workdir: opsi.workdir,
      text: opsi.tugas,
      instructions,
      resumeId: null, // konteks baru, terpisah dari induk
      provider: config.provider,
      model: opsi.agent.model ?? config.model,
      maxTurns: config.maxTurns,
      yolo: false,
      dilarangToolsets: dilarang,
      onDelta: (d) => opsi.onDelta?.(d),
    });

    return {
      runId,
      agentId: opsi.agent.id,
      sukses: true,
      // CLI kadang mengirim teks akhir dua kali (delta + result). Rapikan agar
      // laporan tidak tampil berulang di induk.
      hasil: rapikanDobel(hasil.text.trim()),
      durasiMs: Date.now() - mulai,
    };
  } catch (cause) {
    return {
      runId,
      agentId: opsi.agent.id,
      sukses: false,
      hasil: '',
      durasiMs: Date.now() - mulai,
      error: cause instanceof Error ? cause.message : 'subagent gagal',
    };
  }
}

/**
 * Simpan hasil subagent sebagai activity pada sesi induk.
 *
 * Dengan begitu jejak subagent tetap terlihat pada riwayat percakapan induk,
 * termasuk laporannya, walau konteks model-nya terpisah.
 */
export function catatHasilSubagent(sessionId: string, hasil: HasilSubagent): void {
  const sesi = getSession(sessionId);
  if (sesi === null) return;
  const item = {
    id: `subagent-${hasil.runId}`,
    kind: 'task' as const,
    title: `subagent ${hasil.agentId}`,
    detail: hasil.sukses
      ? hasil.hasil.slice(0, 300)
      : `gagal: ${hasil.error ?? 'tidak diketahui'}`,
    status: (hasil.sukses ? 'ok' : 'error') as 'ok' | 'error',
    at: Date.now(),
  };
  saveSession({
    ...sesi,
    activity: [...sesi.activity, item].slice(-200),
    updatedAt: Date.now(),
  });
}
