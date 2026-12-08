/**
 * Penyimpanan & resolusi API key provider.
 *
 * Urutan resolusi (yang pertama ditemukan menang):
 *   1. Keychain OS (disimpan lewat Settings aplikasi)
 *   2. Env var proses `DEEPSEEK_API_KEY` / `<PROVIDER>_API_KEY`
 *   3. File `.env` milik hermes (`$HERMES_HOME/.env`)
 *
 * Prinsip: nilai key tidak pernah dikirim ke UI atau ditulis ke log.
 * Yang diketahui UI hanya `apiKeySet`.
 *
 * Penyimpanan:
 * - macOS  : `security` (Keychain)
 * - Windows: Credential Manager via modul PowerShell `CredentialManager`
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { hermesHome } from '../agent/gateway-process.ts';
import { platform } from '../platform.ts';

const SERVICE = 'sentry-bot';
const ACCOUNT = 'provider-api-key';

/**
 * Home hermes global user (`~/.hermes`). Dipakai HANYA sebagai sumber baca
 * kredensial, supaya instalasi yang sudah punya key tidak perlu mengisi ulang.
 * Aplikasi tidak pernah menulis ke folder ini.
 */
function globalHermesHome(): string {
  return join(homedir(), '.hermes');
}

async function run(cmd: readonly string[]): Promise<{ code: number; out: string }> {
  const proc = Bun.spawn([...cmd], { stdout: 'pipe', stderr: 'pipe' });
  const out = await new Response(proc.stdout).text();
  const code = await proc.exited;
  return { code, out };
}

function envName(provider: string): string {
  return `${provider.toUpperCase()}_API_KEY`;
}

/** Baca `KEY=value` dari file .env tanpa meng-parse seluruhnya. */
function readDotEnv(path: string, name: string): string | null {
  if (!existsSync(path)) {
    return null;
  }
  try {
    for (const line of readFileSync(path, 'utf-8').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.startsWith(`${name}=`)) {
        continue;
      }
      const value = trimmed
        .slice(name.length + 1)
        .replace(/^["']|["']$/g, '')
        .trim();
      return value.length > 0 ? value : null;
    }
  } catch {
    return null;
  }
  return null;
}

/** Hapus key dari keychain OS (dipakai tombol "hapus kunci"). */
export async function deleteApiKey(provider: string): Promise<boolean> {
  const account = `${ACCOUNT}:${provider}`;
  if (platform === 'darwin') {
    const result = await run(['security', 'delete-generic-password', '-s', SERVICE, '-a', account]);
    // Kode 44 = item tidak ditemukan; anggap berhasil (tidak ada yang tersisa).
    return result.code === 0 || result.code === 44;
  }
  const script = `Remove-StoredCredential -Target '${SERVICE}/${account}' -ErrorAction SilentlyContinue`;
  const result = await run(['powershell', '-NoProfile', '-Command', script]);
  return result.code === 0;
}

/** Ambil key dari keychain OS. */
export async function readKeychain(provider: string): Promise<string | null> {
  const account = `${ACCOUNT}:${provider}`;
  if (platform === 'darwin') {
    const result = await run([
      'security',
      'find-generic-password',
      '-s',
      SERVICE,
      '-a',
      account,
      '-w',
    ]);
    if (result.code !== 0) {
      return null;
    }
    const value = result.out.trim();
    return value.length > 0 ? value : null;
  }

  const script = [
    `$c = Get-StoredCredential -Target '${SERVICE}/${account}'`,
    'if ($c) { [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($c.Password)) }',
  ].join('; ');
  const result = await run(['powershell', '-NoProfile', '-Command', script]);
  if (result.code !== 0) {
    return null;
  }
  const value = result.out.trim();
  return value.length > 0 ? value : null;
}

/**
 * Resolusi key lengkap untuk sebuah provider.
 * Mengembalikan `null` bila tidak ada di sumber mana pun.
 */
export async function resolveApiKey(provider: string): Promise<string | null> {
  const fromKeychain = await readKeychain(provider);
  if (fromKeychain !== null) {
    return fromKeychain;
  }

  const fromEnv = process.env[envName(provider)];
  if (fromEnv !== undefined && fromEnv.trim().length > 0) {
    return fromEnv.trim();
  }

  const name = envName(provider);
  const candidates = [join(hermesHome(), '.env'), join(globalHermesHome(), '.env')];
  for (const path of candidates) {
    const value = readDotEnv(path, name);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

/** True bila key tersedia di sumber mana pun (tanpa mengembalikan nilainya). */
export async function hasApiKey(provider: string): Promise<boolean> {
  return (await resolveApiKey(provider)) !== null;
}

/**
 * Dari mana key berasal. UI memakainya agar tidak menampilkan "tersimpan"
 * padahal key berasal dari file `.env` milik hermes global — user perlu tahu
 * sumbernya untuk bisa menghapusnya.
 */
export type ApiKeySource = 'keychain' | 'env' | 'dotenv' | null;

export async function apiKeySource(provider: string): Promise<ApiKeySource> {
  if ((await readKeychain(provider)) !== null) {
    return 'keychain';
  }
  const fromEnv = process.env[envName(provider)];
  if (fromEnv !== undefined && fromEnv.trim().length > 0) {
    return 'env';
  }
  const name = envName(provider);
  for (const path of [join(hermesHome(), '.env'), join(globalHermesHome(), '.env')]) {
    if (readDotEnv(path, name) !== null) {
      return 'dotenv';
    }
  }
  return null;
}

/** Simpan key baru ke keychain OS. */
export async function saveApiKey(provider: string, value: string): Promise<void> {
  const account = `${ACCOUNT}:${provider}`;

  if (platform === 'darwin') {
    await run(['security', 'delete-generic-password', '-s', SERVICE, '-a', account]);
    const result = await run([
      'security',
      'add-generic-password',
      '-s',
      SERVICE,
      '-a',
      account,
      '-w',
      value,
      '-U',
    ]);
    if (result.code !== 0) {
      throw new Error('Gagal menyimpan API key ke Keychain');
    }
    return;
  }

  const script = [
    `$s = ConvertTo-SecureString '${value.replace(/'/g, "''")}' -AsPlainText -Force`,
    `New-StoredCredential -Target '${SERVICE}/${account}' -UserName '${account}' -SecurePassword $s -Persist LocalMachine | Out-Null`,
  ].join('; ');
  const result = await run(['powershell', '-NoProfile', '-Command', script]);
  if (result.code !== 0) {
    throw new Error('Gagal menyimpan API key ke Windows Credential Manager');
  }
}
