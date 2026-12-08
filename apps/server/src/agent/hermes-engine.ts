/**
 * Deteksi & jalankan mesin hermes-agent.
 *
 * Hermes adalah engine agent (tool, skills, memory) yang ditulis dalam Python.
 * Ia TIDAK ditulis ulang oleh Sentry Bot — kita memanggilnya sebagai proses
 * anak, sama seperti aplikasi referensi.
 *
 * Instalasi resmi hermes:
 *   macOS   : curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash
 *   Windows : iex (irm https://hermes-agent.nousresearch.com/install.ps1)
 *
 * `pip install hermes-agent` TIDAK didukung upstream, jadi sengaja tidak dipakai.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { EngineState } from '@sentry-bot/shared-types';

import { binDir, dataDir, exeSuffix, isWindows, platform } from '../platform.ts';

/** Nama binary hermes per OS. */
const HERMES_BINARY = `hermes${exeSuffix()}`;

/** Lokasi kandidat binary hermes, diurut dari paling spesifik. */
function hermesCandidates(): readonly string[] {
  const candidates: string[] = [];

  const fromEnv = process.env['SENTRY_BOT_HERMES_BIN'];
  if (fromEnv && fromEnv.length > 0) {
    candidates.push(fromEnv);
  }

  // 1. Instalasi TERISOLASI milik aplikasi (hasil tombol "install hermes").
  const isolated = join(dataDir(), 'hermes');
  if (isWindows) {
    candidates.push(join(isolated, 'Scripts', HERMES_BINARY));
    candidates.push(join(isolated, 'bin', HERMES_BINARY));
  } else {
    candidates.push(join(isolated, 'bin', HERMES_BINARY));
    candidates.push(join(isolated, '.venv', 'bin', HERMES_BINARY));
  }

  // 2. Folder bin milik aplikasi, lalu instalasi user (fallback baca-saja).
  candidates.push(join(binDir(), HERMES_BINARY));

  if (isWindows) {
    const localAppData = process.env['LOCALAPPDATA'];
    if (localAppData) {
      candidates.push(join(localAppData, 'hermes', 'hermes-agent', 'bin', HERMES_BINARY));
    }
  } else {
    candidates.push(join(process.env['HOME'] ?? '', '.local', 'bin', 'hermes'));
    candidates.push('/opt/homebrew/bin/hermes');
    candidates.push('/usr/local/bin/hermes');
  }

  return candidates;
}

/** Cari binary hermes yang benar-benar ada di disk. */
export function findHermesBinary(): string | null {
  for (const candidate of hermesCandidates()) {
    if (candidate.length > 0 && existsSync(candidate)) {
      return candidate;
    }
  }

  const fromPath = Bun.which(HERMES_BINARY);
  return fromPath ?? null;
}

/** Cek keberadaan mesin hermes tanpa menjalankannya. */
export async function detectEngine(): Promise<EngineState> {
  const binary = findHermesBinary();

  if (binary === null) {
    return {
      status: 'missing',
      version: null,
      binaryPath: null,
      message: installHint(),
    };
  }

  try {
    const proc = Bun.spawn([binary, '--version'], {
      stdout: 'pipe',
      stderr: 'pipe',
      // `hermes --version` bisa lambat saat proses lain memegang lock.
      timeout: 20_000,
    });
    const text = (await new Response(proc.stdout).text()).trim();
    const exitCode = await proc.exited;

    if (exitCode === 0) {
      return {
        status: 'installed',
        version: text.split('\n')[0] ?? text,
        binaryPath: binary,
        message: null,
      };
    }

    // Binari ada tetapi --version lambat/dimatikan. Tetap `installed` dengan
    // versi tak diketahui: health-check gateway yang menentukan kesiapan asli.
    return {
      status: 'installed',
      version: null,
      binaryPath: binary,
      message: `hermes --version tidak selesai normal (kode ${exitCode}); versi tidak terdeteksi`,
    };
  } catch (cause) {
    return {
      status: 'installed',
      version: null,
      binaryPath: binary,
      message: cause instanceof Error ? cause.message : 'gagal menjalankan hermes',
    };
  }
}

/** Teks bantuan instalasi yang sesuai OS user. */
export function installHint(): string {
  if (isWindows) {
    return 'hermes belum terpasang. Jalankan di PowerShell: iex (irm https://hermes-agent.nousresearch.com/install.ps1)';
  }
  return 'hermes belum terpasang. Jalankan di Terminal: curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash';
}

export const enginePlatform: string = platform;
