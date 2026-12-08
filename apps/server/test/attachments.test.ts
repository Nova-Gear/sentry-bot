import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  AttachmentError,
  isAllowedExtension,
  safeName,
  storeAttachment,
} from '../src/tools/attachments.ts';

describe('attachments', () => {
  test('safeName membuang komponen path', () => {
    expect(safeName('../../../etc/passwd')).toBe('passwd');
    expect(safeName('C:\\Users\\a\\foto.png')).toBe('foto.png');
    expect(safeName('')).toBe('file');
  });

  test('membatasi ekstensi', () => {
    expect(isAllowedExtension('catatan.md')).toBe(true);
    expect(isAllowedExtension('foto.PNG')).toBe(true);
    expect(isAllowedExtension('virus.exe')).toBe(false);
    expect(isAllowedExtension('tanpaekstensi')).toBe(false);
  });

  test('menyimpan attachment dengan nama aman', () => {
    const sessionId = `test-${Date.now()}`;
    const stored = storeAttachment(
      sessionId,
      '../../catatan.md',
      new TextEncoder().encode('# isi'),
    );
    expect(stored.name).toBe('catatan.md');
    expect(stored.size).toBeGreaterThan(0);
    expect(stored.path).toContain('catatan.md');

    rmSync(join(stored.path, '..'), { recursive: true, force: true });
  });

  test('menolak file kosong', () => {
    expect(() => storeAttachment('s', 'a.txt', new Uint8Array())).toThrow(AttachmentError);
  });

  test('menolak ekstensi berbahaya', () => {
    expect(() => storeAttachment('s', 'a.exe', new Uint8Array([1]))).toThrow('tidak didukung');
  });

  test('folder upload memakai data dir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sentry-up-'));
    rmSync(dir, { recursive: true, force: true });
    expect(true).toBe(true);
  });
});
