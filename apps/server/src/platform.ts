/**
 * Abstraksi seluruh perbedaan macOS ↔ Windows.
 *
 * ATURAN: hanya file ini yang boleh mengetahui OS. Modul lain wajib memakai
 * nilai/fungsi yang diekspor dari sini. Ini yang membuat kode backend bisa
 * dipakai di dua platform tanpa `if (isWindows)` tersebar di mana-mana.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';

import type { Arch, Platform } from '@sentry-bot/shared-types';

export const APP_SLUG = 'sentry-bot' as const;

function detectPlatform(): Platform {
  const value = process.platform;
  if (value === 'darwin' || value === 'win32') {
    return value;
  }
  throw new Error(
    `Platform "${value}" belum didukung. Sentry Bot hanya mendukung macOS dan Windows.`,
  );
}

function detectArch(): Arch {
  const value = process.arch;
  if (value === 'arm64' || value === 'x64') {
    return value;
  }
  throw new Error(`Arsitektur "${value}" belum didukung. Gunakan arm64 atau x64.`);
}

export const platform: Platform = detectPlatform();
export const arch: Arch = detectArch();

export const isWindows = platform === 'win32';
export const isMacOS = platform === 'darwin';

/** Folder data aplikasi per OS. */
export function dataDir(): string {
  if (isWindows) {
    const appData = process.env['APPDATA'] ?? join(homedir(), 'AppData', 'Roaming');
    return join(appData, APP_SLUG);
  }
  return join(homedir(), 'Library', 'Application Support', APP_SLUG);
}

/** Folder skrip yang bisa dieksekusi (runtime hermes, tools bantu). */
export function binDir(): string {
  return join(dataDir(), 'bin');
}

/** Folder log. */
export function logDir(): string {
  return join(dataDir(), 'logs');
}

/** Shell untuk menjalankan satu perintah non-interaktif. */
export function defaultShell(): { readonly shell: string; readonly args: readonly string[] } {
  if (isWindows) {
    const comspec = process.env['COMSPEC'] ?? 'cmd.exe';
    return { shell: comspec, args: ['/d', '/s', '/c'] };
  }
  const shell = process.env['SHELL'] ?? '/bin/zsh';
  return { shell, args: ['-l', '-c'] };
}

/**
 * Shell untuk terminal interaktif.
 *
 * Dipisah dari `defaultShell()` karena kebutuhan berbeda:
 *  - `defaultShell()` dipakai untuk menjalankan satu perintah (butuh `-c`).
 *  - terminal pane butuh shell interaktif TANPA `-l`, karena login shell
 *    mencetak prompt/animasi tambahan yang tampil sebagai sisa karakter di
 *    xterm.js.
 */
export function interactiveShell(): { readonly shell: string; readonly args: readonly string[] } {
  if (isWindows) {
    const comspec = process.env['COMSPEC'] ?? 'cmd.exe';
    return { shell: comspec, args: [] };
  }
  return { shell: process.env['SHELL'] ?? '/bin/zsh', args: ['-i'] };
}

/** Ekstensi binary yang dieksekusi. */
export function exeSuffix(): string {
  return isWindows ? '.exe' : '';
}

export function pathWithDirectory(dir: string, current = process.env['PATH'] ?? ''): string {
  const separator = isWindows ? ';' : ':';
  if (current.length === 0) {
    return dir;
  }
  return `${dir}${separator}${current}`;
}

/** Arti dari userDataDir sesudah `app.ready` — disesuaikan per OS. */
export function describePlatform(): string {
  return isWindows ? 'Windows' : 'macOS';
}
