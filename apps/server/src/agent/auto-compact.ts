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

/** Jeda minimum antar auto-compact, supaya tidak menyala berulang tiap turn. */
const JEDA_MS = 5 * 60_000;

/** Jejak compact terakhir per sesi (in-memory, cukup untuk mencegah pengulangan). */
const terakhirCompact = new Map<string, number>();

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

  // Setelah ringkasan, `tokensUsed` pada pesan yang tersisa masih milik turn
  // lama yang besar. Tanpa jeda ini, auto-compact menyala di setiap turn.
  const kapan = terakhirCompact.get(sessionId);
  if (kapan !== undefined && Date.now() - kapan < JEDA_MS) {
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

  // `tokensUsed` adalah total token turn dan bisa melebihi contextWindow.
  // Persentase dibatasi 100 agar pesan tidak menampilkan angka mustahil
  // seperti "178% penuh".
  const persen = Math.min(100, (terpakai / contextWindow) * 100);
  if (persen < AMBANG_PERSEN) {
    return { terjadi: false };
  }

  try {
    const hasil = await ringkasSesi(sessionId);
    terakhirCompact.set(sessionId, Date.now());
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
