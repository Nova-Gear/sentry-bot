/**
 * Store global config aplikasi memakai runes Svelte 5.
 * Komponen membaca nilai lewat getter; mutasi hanya lewat fungsi yang
 * diekspor di sini (satu sumber kebenaran).
 */
import type { AppConfig } from '@sentry-bot/shared-types';

import { apiGet, apiPost } from '../api/client.ts';

let config = $state<AppConfig | null>(null);
let error = $state<string | null>(null);
let loading = $state(true);

export const appConfig = {
  get value(): AppConfig | null {
    return config;
  },
  get error(): string | null {
    return error;
  },
  get loading(): boolean {
    return loading;
  },
};

export async function refreshConfig(): Promise<void> {
  loading = true;
  error = null;
  try {
    config = await apiGet<AppConfig>('/api/config');
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal memuat config';
  } finally {
    loading = false;
  }
}

/**
 * Muat ulang config saat gateway belum siap, berhenti begitu `ready`.
 *
 * Start gateway bisa memakan ~20 detik. Tanpa ini status bar terus
 * menampilkan "stopped" walau gateway sudah hidup, sehingga user mengira
 * aplikasi rusak. Dijeda 2 detik agar ringan.
 */
export function watchGateway(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dihentikan = false;

  const jadwalkan = (): void => {
    if (dihentikan) return;
    timer = setTimeout(async () => {
      const siap = config?.gateway === 'ready' || config?.gateway === 'error';
      if (siap) return;
      await refreshConfig().catch(() => undefined);
      jadwalkan();
    }, 2_000);
  };

  jadwalkan();
  return () => {
    dihentikan = true;
    if (timer !== null) clearTimeout(timer);
  };
}

/** Simpan API key ke keychain OS lewat backend, lalu muat ulang config. */
export async function saveApiKey(apiKey: string): Promise<void> {
  await apiPost<{ apiKey: string }, { apiKeySet: boolean }>('/api/api-key', { apiKey });
  await refreshConfig();
}
