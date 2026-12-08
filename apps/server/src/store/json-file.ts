/**
 * Penyimpanan file kecil berbasis JSON.
 *
 * Dipakai untuk config dan metadata sesi. Ditulis secara atomik (tulis ke file
 * sementara lalu rename) supaya proses yang mati di tengah penulisan tidak
 * merusak file yang sudah ada.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function readJson<T>(path: string): T | null {
  if (!existsSync(path)) {
    return null;
  }
  try {
    const raw = readFileSync(path, 'utf-8');
    return JSON.parse(raw) as T;
  } catch (cause) {
    throw new Error(`Gagal membaca JSON dari ${path}`, { cause });
  }
}

export function writeJson(path: string, value: unknown): void {
  const tempPath = `${path}.tmp`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf-8');
  renameSync(tempPath, path);
}

export function ensureDir(path: string): void {
  mkdirSync(path, { recursive: true });
}
