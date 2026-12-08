import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  listDirectory,
  readWorkspaceFile,
  resolveInside,
  WorkspaceError,
} from '../src/tools/workspace.ts';

function makeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sentry-ws-'));
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'README.md'), '# halo');
  writeFileSync(join(root, 'src', 'index.ts'), 'export const x = 1;');
  return root;
}

describe('workspace', () => {
  const root = makeRoot();

  test('menolak path keluar workspace', () => {
    expect(() => resolveInside(root, '../../etc/passwd')).toThrow(WorkspaceError);
    expect(() => resolveInside(root, '/etc/passwd')).toThrow(WorkspaceError);
  });

  test('mengizinkan path di dalam workspace', () => {
    expect(resolveInside(root, 'src/index.ts')).toContain('src/index.ts');
  });

  test('daftar direktori: folder dulu, lalu file', () => {
    const entries = listDirectory(root, '');
    expect(entries[0]?.kind).toBe('dir');
    expect(entries.map((entry) => entry.name)).toContain('README.md');
  });

  test('membaca file teks', () => {
    const file = readWorkspaceFile(root, 'README.md');
    expect(file.content).toBe('# halo');
    expect(file.truncated).toBe(false);
  });

  test('menolak file yang tidak ada', () => {
    expect(() => readWorkspaceFile(root, 'tidak-ada.txt')).toThrow(WorkspaceError);
  });

  test('menolak file biner', () => {
    writeFileSync(join(root, 'bin.dat'), Buffer.from([0x00, 0x01, 0x02]));
    expect(() => readWorkspaceFile(root, 'bin.dat')).toThrow('biner');
  });

  test('setelah selesai, bersihkan', () => {
    rmSync(root, { recursive: true, force: true });
    expect(true).toBe(true);
  });
});
