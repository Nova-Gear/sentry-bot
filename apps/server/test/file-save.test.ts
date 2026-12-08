import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { WorkspaceError, writeWorkspaceFile } from '../src/tools/workspace.ts';

/**
 * Editor menulis file di workspace. Yang diuji di sini adalah semua batas
 * keamanannya, karena satu lubang = menulis file sembarang di disk user.
 */
describe('write workspace file', () => {
  const root = mkdtempSync(join(tmpdir(), 'sentry-write-'));
  const filePath = join(root, 'catatan.md');
  writeFileSync(filePath, 'asli');

  test('menulis isi baru', () => {
    const result = writeWorkspaceFile(root, 'catatan.md', 'isi baru');
    expect(result.size).toBeGreaterThan(0);
    expect(readFileSync(filePath, 'utf-8')).toBe('isi baru');
  });

  test('menolak path di luar workspace', () => {
    expect(() => writeWorkspaceFile(root, '../../etc/passwd', 'x')).toThrow(WorkspaceError);
    expect(() => writeWorkspaceFile(root, '/etc/passwd', 'x')).toThrow('di luar workspace');
  });

  test('menolak file yang tidak ada (tidak membuat file baru)', () => {
    expect(() => writeWorkspaceFile(root, 'belum-ada.txt', 'x')).toThrow('tidak ditemukan');
  });

  test('menolak folder', () => {
    expect(() => writeWorkspaceFile(root, '', 'x')).toThrow();
  });

  test('menolak isi melebihi batas 2 MB', () => {
    const big = 'x'.repeat(2 * 1024 * 1024 + 1);
    expect(() => writeWorkspaceFile(root, 'catatan.md', big)).toThrow('melebihi');
  });

  test('mendeteksi perubahan di disk sejak dibuka (konflik)', () => {
    writeFileSync(filePath, 'v1');
    const openMtime = statSync(filePath).mtimeMs;

    // Simulasikan agent mengubah file setelah user membukanya.
    writeFileSync(filePath, 'v2-dari-agent');
    const future = new Date(Date.now() + 60_000);
    utimesSync(filePath, future, future);

    expect(() =>
      writeWorkspaceFile(root, 'catatan.md', 'v3-timpa', { expectedMtime: openMtime }),
    ).toThrow('berubah di disk');
    expect(readFileSync(filePath, 'utf-8')).toBe('v2-dari-agent');
  });

  test('menyimpan bila mtime masih cocok', () => {
    writeFileSync(filePath, 'sekarang');
    const mtime = statSync(filePath).mtimeMs;
    const result = writeWorkspaceFile(root, 'catatan.md', 'disimpan', { expectedMtime: mtime });
    expect(result.path).toBe('catatan.md');
    expect(readFileSync(filePath, 'utf-8')).toBe('disimpan');
  });

  test('bersihkan', () => {
    rmSync(root, { recursive: true, force: true });
    expect(true).toBe(true);
  });
});
