import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildPromptParts } from '../src/agent/prompt-parts.ts';
import { clearSnapshots, ensureSnapshot, readSnapshot } from '../src/tools/snapshots.ts';

describe('snapshots', () => {
  const sessionId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

  test('snapshot pertama dibuat, yang kedua tidak menimpa', () => {
    const first = ensureSnapshot(sessionId, 'src/index.ts', 'versi-awal');
    const second = ensureSnapshot(sessionId, 'src/index.ts', 'versi-editan');
    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(readSnapshot(sessionId, 'src/index.ts')).toBe('versi-awal');
    clearSnapshots(sessionId);
  });

  test('membaca snapshot yang tidak ada mengembalikan null', () => {
    expect(readSnapshot(sessionId, 'tidak-ada.ts')).toBeNull();
  });

  test('sessionId tidak valid diabaikan (cegah path injection)', () => {
    expect(ensureSnapshot('../../evil', 'a.txt', 'x')).toBe(false);
    expect(readSnapshot('../../evil', 'a.txt')).toBeNull();
  });

  test('clearSnapshots menghapus folder', () => {
    ensureSnapshot(sessionId, 'a.txt', 'isi');
    clearSnapshots(sessionId);
    expect(readSnapshot(sessionId, 'a.txt')).toBeNull();
  });
});

describe('prompt parts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sentry-parts-'));

  test('teks user selalu jadi part pertama', () => {
    const parts = buildPromptParts('halo', []);
    expect(parts[0]).toEqual({ type: 'text', text: 'halo' });
  });

  test('file teks disisipkan dengan label nama', () => {
    const path = join(dir, 'catatan.md');
    writeFileSync(path, '# judul');
    const parts = buildPromptParts('ringkas ini', [{ path, name: 'catatan.md', kind: 'text' }]);
    expect(parts.length).toBe(2);
    expect(parts[1]?.text).toContain('--- lampiran: catatan.md ---');
    expect(parts[1]?.text).toContain('# judul');
  });

  test('gambar dikirim sebagai data URI', () => {
    const path = join(dir, 'foto.png');
    writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const parts = buildPromptParts('lihat', [{ path, name: 'foto.png', kind: 'image' }]);
    expect(parts[1]?.type).toBe('image_url');
    expect(parts[1]?.image_url?.url.startsWith('data:image/png;base64,')).toBe(true);
  });

  test('file yang tidak ada dilewati, bukan crash', () => {
    const parts = buildPromptParts('x', [
      { path: join(dir, 'hilang.png'), name: 'hilang.png', kind: 'image' },
    ]);
    expect(parts.length).toBe(1);
  });

  test('ekstensi gambar tak dikenal dilewati', () => {
    const path = join(dir, 'aneh.bmp');
    writeFileSync(path, 'x');
    const parts = buildPromptParts('x', [{ path, name: 'aneh.bmp', kind: 'image' }]);
    expect(parts.length).toBe(1);
  });

  test('isi file tidak berubah (tidak menulis ulang)', () => {
    const path = join(dir, 'dibaca.md');
    writeFileSync(path, 'asli');
    buildPromptParts('x', [{ path, name: 'dibaca.md', kind: 'text' }]);
    expect(readFileSync(path, 'utf-8')).toBe('asli');
    rmSync(dir, { recursive: true, force: true });
  });
});
