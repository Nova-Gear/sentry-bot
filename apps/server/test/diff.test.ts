import { describe, expect, test } from 'bun:test';

import { diffLines, diffStats } from '../src/tools/diff.ts';

describe('diff', () => {
  test('file tanpa perubahan menghasilkan semua baris equal', () => {
    const lines = diffLines('a\nb\n', 'a\nb\n');
    expect(lines.every((line) => line.kind === 'equal')).toBe(true);
    expect(diffStats(lines)).toEqual({ added: 0, removed: 0 });
  });

  test('mendeteksi baris tambahan', () => {
    const lines = diffLines('a\nb\n', 'a\nb\nc\n');
    const stats = diffStats(lines);
    expect(stats.added).toBe(1);
    expect(stats.removed).toBe(0);
    expect(lines.some((line) => line.kind === 'add' && line.text === 'c')).toBe(true);
  });

  test('mendeteksi baris terhapus', () => {
    const stats = diffStats(diffLines('a\nb\nc\n', 'a\nc\n'));
    expect(stats.removed).toBe(1);
    expect(stats.added).toBe(0);
  });

  test('mendeteksi penggantian sebagai tambah+hapus', () => {
    const stats = diffStats(diffLines('lama\n', 'baru\n'));
    expect(stats.added).toBe(1);
    expect(stats.removed).toBe(1);
  });

  test('nomor baris terisi sesuai sisinya', () => {
    const lines = diffLines('a\nb\n', 'a\nx\nb\n');
    const added = lines.find((line) => line.kind === 'add');
    expect(added?.oldLine).toBeNull();
    expect(added?.newLine).toBe(2);
  });

  test('menormalkan CRLF', () => {
    expect(diffStats(diffLines('a\r\nb\r\n', 'a\nb\n'))).toEqual({ added: 0, removed: 0 });
  });

  test('teks kosong vs berisi', () => {
    const stats = diffStats(diffLines('', 'halo\n'));
    expect(stats.added).toBeGreaterThan(0);
  });
});
