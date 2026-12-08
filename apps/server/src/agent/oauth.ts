/**
 * Login provider lewat OAuth (device code) memakai CLI hermes resmi.
 *
 * Kenapa memanggil CLI, bukan implementasi OAuth sendiri:
 *  - setiap provider punya alur & endpoint berbeda (Nous, Codex, Anthropic, …)
 *  - kredensial harus disimpan dalam format yang dikenali hermes
 *  - CLI sudah menangani device-code, poll, refresh, dan penyimpanan token
 *
 * Kontrak output yang diparse (stabil di v0.14–v0.23):
 *   1. Open: <url>              (verification URL)
 *   enter code: <user_code>     (kode yang diketik user)
 *
 * Aplikasi TIDAK menyimpan token sendiri; setelah CLI sukses, hermes gateway
 * memakai kredensial tersebut.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { hermesHome } from './gateway-process.ts';

export type LoginStatus = 'idle' | 'waiting' | 'done' | 'error';

export interface LoginState {
  readonly status: LoginStatus;
  readonly provider: string | null;
  /** URL yang harus dibuka user. */
  readonly verificationUrl: string | null;
  /** Kode yang harus diketik di halaman tersebut. */
  readonly userCode: string | null;
  readonly message: string | null;
}

interface State extends LoginState {
  startedAt?: number;
}

let state: State = {
  status: 'idle',
  provider: null,
  verificationUrl: null,
  userCode: null,
  message: null,
};

let child: Bun.Subprocess | null = null;

export function loginState(): LoginState {
  // Batalkan tampilan lama setelah 10 menit agar tidak menggantung di UI.
  if (state.status === 'waiting' && state.startedAt !== undefined) {
    if (Date.now() - state.startedAt > 10 * 60_000) {
      state = { ...state, status: 'error', message: 'waktu habis, coba lagi' };
    }
  }
  const { status, provider, verificationUrl, userCode, message } = state;
  return { status, provider, verificationUrl, userCode, message };
}

function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
}

/** Provider yang mendukung OAuth lewat CLI. */
export const OAUTH_PROVIDERS = ['nous', 'anthropic', 'openai-codex', 'openrouter'] as const;

export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export function isOAuthProvider(value: string): value is OAuthProvider {
  return (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

/** Lokasi file auth hermes milik aplikasi. */
export function authFilePath(): string {
  return join(hermesHome(), 'auth.json');
}

/**
 * True bila ada kredensial OAuth yang benar-benar bisa dipakai.
 *
 * File `auth.json` bisa ada tapi kosong (`providers: []`) — itu bukan login
 * sukses. Kita periksa adanya minimal satu provider dengan `access_token`.
 */
export function hasAuthFile(): boolean {
  const path = authFilePath();
  if (!existsSync(path)) {
    return false;
  }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf-8')) as {
      providers?: Record<string, { access_token?: unknown; refresh_token?: unknown }>;
      credential_pool?: Record<string, unknown[]>;
    };

    const providers = parsed.providers ?? {};
    const withToken = Object.values(providers).some(
      (entry) => typeof entry?.access_token === 'string' && entry.access_token.length > 0,
    );
    if (withToken) {
      return true;
    }

    // API-key pool juga dihitung sebagai kredensial terpakai.
    const pool = parsed.credential_pool ?? {};
    return Object.values(pool).some((list) => Array.isArray(list) && list.length > 0);
  } catch {
    return false;
  }
}

/**
 * Baris sukses yang dicetak CLI setelah user menyetujui di browser.
 * Sumber: `hermes_cli/auth_device_flow.py` → `_print_login_success`.
 */
const SUCCESS_LINE = /Login successful!/i;

/** Pola baris yang membawa URL verifikasi / kode. */
const URL_LINE = /Open:\s*(https?:\/\/\S+)/i;
const URL_FALLBACK = /(https?:\/\/\S+)/i;
const CODE_LINE = /(?:enter code|verification code|kode)\s*:?\s*([A-Z0-9][A-Z0-9-]{3,})/i;

/** Ekstrak detail login dari satu baris output CLI. */
export function parseLoginLine(line: string): { url?: string; code?: string } {
  const clean = line.replace(/\u001b\[[0-9;]*m/g, '').trim();
  const result: { url?: string; code?: string } = {};

  const urlMatch = URL_LINE.exec(clean) ?? URL_FALLBACK.exec(clean);
  if (urlMatch?.[1] !== undefined) {
    result.url = urlMatch[1].replace(/[).,]+$/, '');
  }

  const codeMatch = CODE_LINE.exec(clean);
  if (codeMatch?.[1] !== undefined) {
    result.code = codeMatch[1];
  }

  return result;
}

/**
 * Mulai login untuk satu provider.
 *
 * `--no-browser` dipakai supaya aplikasi desktop yang membuka URL (lewat
 * shell/Tauri), bukan proses CLI di background.
 */
export async function startLogin(provider: OAuthProvider): Promise<void> {
  if (state.status === 'waiting') {
    return;
  }

  set({
    status: 'waiting',
    provider,
    verificationUrl: null,
    userCode: null,
    message: 'menghubungi provider…',
    startedAt: Date.now(),
  });

  try {
    // Simpan referensi lokal: `cancelLogin()` boleh mengosongkan `child`
    // kapan saja, dan kita tetap butuh handle ini untuk membaca sisa output.
    const proc = Bun.spawn(['hermes', 'auth', 'add', provider, '--type', 'oauth', '--no-browser'], {
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, HERMES_HOME: hermesHome(), HERMES_NON_INTERACTIVE: '1' },
    });
    child = proc;

    const stdout = proc.stdout;
    if (stdout === undefined || typeof stdout === 'number') {
      throw new Error('output CLI tidak bisa dibaca');
    }

    const reader = stdout.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (SUCCESS_LINE.test(line)) {
          set({
            status: 'done',
            message: `${provider} berhasil login`,
            verificationUrl: null,
            userCode: null,
          });
        }
        const parsed = parseLoginLine(line);
        set({
          ...(parsed.url !== undefined ? { verificationUrl: parsed.url } : {}),
          ...(parsed.code !== undefined ? { userCode: parsed.code } : {}),
          ...(parsed.url !== undefined ? { message: 'buka URL dan masukkan kode' } : {}),
        });
      }
    }

    const exitCode = await proc.exited;
    const cancelled = child !== proc;
    if (child === proc) {
      child = null;
    }

    // Pembatalan sudah mengatur statusnya sendiri; jangan ditimpa.
    if (cancelled) {
      return;
    }

    if (exitCode === 0) {
      set({
        status: 'done',
        message: `${provider} berhasil login`,
        verificationUrl: null,
        userCode: null,
      });
    } else {
      set({
        status: 'error',
        message: `login gagal (kode ${exitCode}). Coba lagi atau pakai API key.`,
      });
    }
  } catch (cause) {
    child = null;
    // Jangan menimpa pesan pembatalan yang sudah diset `cancelLogin()`.
    if (state.status !== 'error') {
      set({
        status: 'error',
        message: cause instanceof Error ? cause.message : 'login gagal dimulai',
      });
    }
  }
}

export function cancelLogin(): void {
  if (child !== null) {
    try {
      child.kill();
    } catch {
      // sudah selesai
    }
    child = null;
  }
  set({ status: 'idle', message: 'login dibatalkan', verificationUrl: null, userCode: null });
}
