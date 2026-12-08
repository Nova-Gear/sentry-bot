/**
 * Persona ("bots") per sesi.
 *
 * Desain: persona dikirim sebagai `instructions` pada setiap run
 * (`/v1/runs` menerimanya sebagai system prompt ephemeral). Kita TIDAK menulis
 * `SOUL.md` dan tidak menyentuh config global hermes — persona hanya berlaku
 * untuk percakapan yang memakainya, dan bisa dinonaktifkan tanpa sisa.
 *
 * Persona disimpan sebagai file milik aplikasi di `<data>/personas.json`.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { dataDir } from '../platform.ts';
import { readJson, writeJson } from './json-file.ts';

/** Batas panjang agar tidak mengirim system prompt raksasa.
 *  Dinaikkan dari 8.000 agar file persona seperti SOUL.md (~55 KB) bisa diimpor. */
const MAX_PERSONA_CHARS = 100_000;

export interface Persona {
  readonly id: string;
  readonly name: string;
  /** Instruksi gaya/perilaku yang dikirim sebagai system prompt. */
  readonly instructions: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export class PersonaError extends Error {}

export function personasPath(): string {
  return join(dataDir(), 'personas.json');
}

/** Parser file persona; selalu mengembalikan array (kosong bila belum ada). */
export function listPersonas(): readonly Persona[] {
  const stored = readJson<{ personas?: unknown }>(personasPath());
  if (stored === null || !Array.isArray(stored.personas)) {
    return [];
  }
  return stored.personas.filter(isPersona);
}

function isPersona(value: unknown): value is Persona {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const item = value as Record<string, unknown>;
  return (
    typeof item['id'] === 'string' &&
    typeof item['name'] === 'string' &&
    typeof item['instructions'] === 'string'
  );
}

function persist(personas: readonly Persona[]): void {
  writeJson(personasPath(), { personas });
}

function validate(name: string, instructions: string): void {
  if (name.trim().length === 0) {
    throw new PersonaError('Nama persona wajib diisi');
  }
  if (name.trim().length > 60) {
    throw new PersonaError('Nama persona maksimal 60 karakter');
  }
  if (instructions.trim().length === 0) {
    throw new PersonaError('Instruksi persona wajib diisi');
  }
  if (instructions.length > MAX_PERSONA_CHARS) {
    throw new PersonaError(`Instruksi melebihi ${MAX_PERSONA_CHARS} karakter`);
  }
}

/** Buat persona baru. */
export function createPersona(name: string, instructions: string): readonly Persona[] {
  validate(name, instructions);
  const now = Date.now();
  const persona: Persona = {
    id: crypto.randomUUID(),
    name: name.trim(),
    instructions: instructions.trim(),
    createdAt: now,
    updatedAt: now,
  };
  const personas = [...listPersonas(), persona];
  persist(personas);
  return personas;
}

/** Perbarui persona yang ada. */
export function updatePersona(
  id: string,
  patch: { readonly name?: string; readonly instructions?: string },
): readonly Persona[] {
  const existing = listPersonas();
  const current = existing.find((persona) => persona.id === id);
  if (current === undefined) {
    throw new PersonaError('Persona tidak ditemukan');
  }

  const name = patch.name ?? current.name;
  const instructions = patch.instructions ?? current.instructions;
  validate(name, instructions);

  const personas = existing.map((persona) =>
    persona.id === id
      ? { ...persona, name: name.trim(), instructions: instructions.trim(), updatedAt: Date.now() }
      : persona,
  );
  persist(personas);
  return personas;
}

/** Hapus persona. */
export function deletePersona(id: string): readonly Persona[] {
  const existing = listPersonas();
  if (!existing.some((persona) => persona.id === id)) {
    throw new PersonaError('Persona tidak ditemukan');
  }
  const personas = existing.filter((persona) => persona.id !== id);
  persist(personas);
  return personas;
}

/** Ambil instruksi persona berdasarkan id (null bila tidak ada). */
export function personaInstructions(id: string): string | null {
  const persona = listPersonas().find((item) => item.id === id);
  if (persona === undefined) {
    return null;
  }
  // Instruksi mentah sebagai system prompt sering diabaikan model saat
  // berbenturan dengan kebiasaan bawaan (mis. "maks 3 baris" ditimpa
  // penjelasan panjang). Framing eksplisit + pengulangan batasan di akhir
  // membuat instruksi dibaca sebagai perintah yang mengikat.
  return [
    `Kamu menjalankan PERSONA "${persona.name}". Instruksi berikut WAJIB dipatuhi`,
    'di atas kebiasaan bawaanmu. Bila sebuah aturan menyebut batas panjang,',
    'jumlah poin, format, atau larangan, patuhi secara harfiah — jangan',
    'menjelaskan bahwa kamu mematuhinya, langsung terapkan.',
    '',
    persona.instructions,
    '',
    `Ingat: persona "${persona.name}" mengikat. Terapkan setiap batasan di atas`,
    'pada jawaban berikutnya tanpa pengecualian.',
  ].join('\n');
}

export function clearPersonas(): void {
  if (existsSync(personasPath())) {
    persist([]);
  }
}
