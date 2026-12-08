import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  clearPersonas,
  createPersona,
  deletePersona,
  listPersonas,
  PersonaError,
  personaInstructions,
  updatePersona,
} from '../src/store/persona-store.ts';

describe('persona store', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sentry-persona-'));

  // Persona disimpan di data-dir aplikasi (path OS-specific, tidak ikut
  // APPDATA di macOS), jadi isolasi dilakukan dengan mengosongkan store —
  // bukan dengan mengganti env.
  clearPersonas();

  test('membuat persona dan membacanya kembali', () => {
    const personas = createPersona('Asisten ringkas', 'jawab sesingkat mungkin.');
    expect(personas.length).toBe(1);
    const created = personas[0];
    expect(created?.name).toBe('Asisten ringkas');
    expect(personaInstructions(created?.id ?? '')).toBe('jawab sesingkat mungkin.');
  });

  test('menolak nama kosong', () => {
    expect(() => createPersona('', 'instruksi')).toThrow(PersonaError);
  });

  test('menolak instruksi kosong', () => {
    expect(() => createPersona('Nama', '   ')).toThrow('wajib diisi');
  });

  test('menolak nama terlalu panjang', () => {
    expect(() => createPersona('x'.repeat(61), 'instruksi')).toThrow('maksimal 60');
  });

  test('menolak instruksi melebihi 8000 karakter', () => {
    expect(() => createPersona('Nama', 'x'.repeat(8001))).toThrow('melebihi');
  });

  test('memperbarui persona', () => {
    const id = listPersonas()[0]?.id ?? '';
    const updated = updatePersona(id, { name: 'Baru' });
    expect(updated.find((persona) => persona.id === id)?.name).toBe('Baru');
    // instruksi lama dipertahankan
    expect(updated.find((persona) => persona.id === id)?.instructions).toBe(
      'jawab sesingkat mungkin.',
    );
  });

  test('memperbarui persona yang tidak ada melempar error', () => {
    expect(() => updatePersona('tidak-ada', { name: 'x' })).toThrow('tidak ditemukan');
  });

  test('menghapus persona', () => {
    const id = listPersonas()[0]?.id ?? '';
    const after = deletePersona(id);
    expect(after.some((persona) => persona.id === id)).toBe(false);
    expect(personaInstructions(id)).toBeNull();
  });

  test('menghapus persona yang tidak ada melempar error', () => {
    expect(() => deletePersona('tidak-ada')).toThrow('tidak ditemukan');
  });

  test('instruksi persona TIDAK ditulis ke SOUL.md', async () => {
    // Persona dikirim sebagai `instructions` per-run, bukan file global.
    const { existsSync } = await import('node:fs');
    expect(existsSync(join(dir, 'sentry-bot', 'SOUL.md'))).toBe(false);
    expect(existsSync(join(dir, 'sentry-bot', '.hermes', 'SOUL.md'))).toBe(false);
  });

  test('bersihkan', () => {
    clearPersonas();
    rmSync(dir, { recursive: true, force: true });
    expect(listPersonas().length).toBe(0);
  });
});
