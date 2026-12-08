import { describe, expect, test } from 'bun:test';

import { validateWorkdir, WorkdirError } from '../src/store/workdir-store.ts';

describe('workdir validation', () => {
  test('menerima folder yang ada', () => {
    expect(validateWorkdir('/tmp')).toBe('/tmp');
  });

  test('menolak path kosong', () => {
    expect(() => validateWorkdir('')).toThrow(WorkdirError);
  });

  test('menolak folder yang tidak ada', () => {
    expect(() => validateWorkdir('/tidak/ada/folder/xyz')).toThrow('tidak ditemukan');
  });

  test('menolak file biasa', () => {
    expect(() => validateWorkdir('/etc/hosts')).toThrow('bukan folder');
  });

  test('menyelesaikan path relatif menjadi absolut', () => {
    const result = validateWorkdir('.');
    expect(result.startsWith('/')).toBe(true);
  });
});
