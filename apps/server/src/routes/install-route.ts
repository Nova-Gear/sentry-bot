/** Route instalasi engine hermes. */

import { detectEngine } from '../agent/hermes-engine.ts';
import { cancelInstall, fetchStages, installState, startInstall } from '../agent/installer.ts';
import { badRequest, ok } from './respond.ts';

/**
 * Cache status engine.
 *
 * `detectEngine()` menyentuh filesystem dan butuh ~0,7s. Tanpa cache, setiap
 * kali panel pengaturan dibuka user menunggu selama itu. Status tidak berubah
 * spontan, jadi hasilnya disimpan sebentar dan dibuang saat ada instalasi.
 */
const ENGINE_TTL_MS = 60_000;
let engineCache: { value: Awaited<ReturnType<typeof detectEngine>>; at: number } | null = null;

/** Buang cache agar pemanggilan berikutnya mendeteksi ulang (mis. setelah install). */
export function invalidateEngineCache(): void {
  engineCache = null;
}

async function cachedEngine(): Promise<Awaited<ReturnType<typeof detectEngine>>> {
  if (engineCache !== null && Date.now() - engineCache.at < ENGINE_TTL_MS) {
    return engineCache.value;
  }
  const value = await detectEngine();
  engineCache = { value, at: Date.now() };
  return value;
}

/** GET /api/install-hermes — status + daftar stage. */
export async function status(): Promise<Response> {
  const engine = await cachedEngine();
  const install = installState();
  // Selama proses install, status engine berubah cepat: jangan pakai cache.
  if (install.status !== 'idle') {
    invalidateEngineCache();
  }
  return ok({
    engine,
    install,
    stages: await fetchStages().catch(() => []),
  });
}

/** POST /api/install-hermes — mulai instalasi. */
export async function start(): Promise<Response> {
  const state = installState();
  if (state.status === 'running') {
    return badRequest('Instalasi sedang berjalan');
  }

  invalidateEngineCache();
  // Jalankan di latar belakang; UI memantau lewat GET.
  void startInstall();
  return ok({ started: true });
}

/** POST /api/install-hermes/cancel — batalkan. */
export function cancel(): Response {
  invalidateEngineCache();
  cancelInstall();
  return ok({ cancelled: true });
}
