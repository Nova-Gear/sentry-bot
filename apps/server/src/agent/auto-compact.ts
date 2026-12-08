/**
 * Auto-compact: ringkas percakapan sebelum konteks model penuh.
 *
 * Berbeda dengan `/compact` manual, ini berjalan sendiri ketika pemakaian token
 * melewati ambang. Ambang dinyatakan sebagai **buffer**: sisa ruang yang ingin
 * dijaga bebas, sama seperti `compaction.buffer` di OpenCode.
 */
import { loadConfig } from '../store/config-store.ts';
import { getSession } from '../store/session-store.ts';
import { contextWindowFor } from '../routes/model-route.ts';
import { ringkasSesi } from '../routes/compact-route.ts';

/**
 * Persentase konteks yang dipakai sebelum auto-compact dipicu.
 * Bisa ditimpa lewat `SENTRY_BOT_AUTO_COMPACT_AT` untuk pengujian.
 */
const AMBANG_PERSEN = Number.parseInt(process.env['SENTRY_BOT_AUTO_COMPACT_AT'] ?? '85', 10) || 85;

export interface AutoCompactResult {
  readonly terjadi: boolean;
  readonly sebelum?: number;
  readonly sesudah?: number;
  readonly pesan?: string;
}

/**
 * Periksa dan jalankan auto-compact bila perlu.
 *
 * Pemakaian dihitung dari `tokensUsed` pesan terakhir (nilai total token turn
 * sebelumnya), dibandingkan dengan `contextWindow` model. Tidak pernah melempar:
 * kegagalan diringkas menjadi pesan agar turn utama tetap berjalan.
 */
export async function autoCompact(sessionId: string): Promise<AutoCompactResult> {
  const session = getSession(sessionId);
  if (session === null) {
    return { terjadi: false };
  }

  const terakhir = [...session.messages].reverse().find((m) => typeof m.tokensUsed === 'number');
  const terpakai = terakhir?.tokensUsed;
  if (terpakai === undefined) {
    return { terjadi: false };
  }

  const config = loadConfig();
  const { contextWindow } = await contextWindowFor(
    config.provider,
    config.model,
    config.baseUrl,
  );
  if (contextWindow === undefined || contextWindow <= 0) {
    return { terjadi: false };
  }

  const persen = (terpakai / contextWindow) * 100;
  if (persen < AMBANG_PERSEN) {
    return { terjadi: false };
  }

  try {
    const hasil = await ringkasSesi(sessionId);
    return {
      terjadi: true,
      sebelum: terpakai,
      sesudah: hasil.dipangkas,
      pesan: `Konteks ${Math.round(persen)}% penuh — percakapan diringkas otomatis (${hasil.dipangkas} pesan).`,
    };
  } catch (cause) {
    return {
      terjadi: false,
      pesan: `Auto-compact gagal: ${cause instanceof Error ? cause.message : 'tidak diketahui'}`,
    };
  }
}

/** Ambang yang dipakai, untuk ditampilkan di UI/dokumentasi. */
export const AUTO_COMPACT_THRESHOLD = AMBANG_PERSEN;
