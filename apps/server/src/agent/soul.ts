/**
 * Baca dan tulis `SOUL.md` milik hermes.
 *
 * Persona adalah milik hermes: berkas ini yang dibaca gateway saat menyusun
 * system prompt. Aplikasi **tidak menyimpan salinan** — endpoint di bawah hanya
 * membaca dan menulis berkas yang sama, sehingga yang diedit di UI adalah SOUL
 * yang benar-benar dipakai model.
 *
 * Lokasi mengikuti `HERMES_HOME` (lihat `gateway-process.ts`), sehingga aplikasi
 * memakai SOUL di folder datanya sendiri, bukan `~/.hermes` milik CLI global.
 */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { hermesHome } from './gateway-process.ts';

/** Batas ukuran agar UI tidak dibuat macet oleh berkas raksasa. */
const BATAS_BYTE = 200_000;

export function soulPath(): string {
  return join(hermesHome(), 'SOUL.md');
}

export interface SoulIsi {
  readonly path: string;
  readonly text: string;
  readonly ada: boolean;
}

/** Baca SOUL.md. Bila belum ada, kembalikan teks kosong dengan `ada: false`. */
export async function bacaSoul(): Promise<SoulIsi> {
  const path = soulPath();
  if (!existsSync(path)) {
    return { path, text: '', ada: false };
  }
  const text = await readFile(path, 'utf-8');
  return { path, text, ada: true };
}

/**
 * Tulis SOUL.md.
 *
 * Ditulis apa adanya (bukan ditambahkan) supaya UI bisa mengedit penuh.
 * Perubahan berlaku pada turn berikutnya: gateway membaca berkas ini saat
 * menyusun prompt, jadi tidak perlu restart proses.
 */
export async function tulisSoul(text: string): Promise<SoulIsi> {
  if (Buffer.byteLength(text, 'utf-8') > BATAS_BYTE) {
    throw new Error(`SOUL.md melebihi batas ${Math.round(BATAS_BYTE / 1000)} KB`);
  }
  const path = soulPath();
  await writeFile(path, text, 'utf-8');
  return { path, text, ada: true };
}
