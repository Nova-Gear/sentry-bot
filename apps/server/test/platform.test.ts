import { describe, expect, test } from 'bun:test';

import {
  dataDir,
  defaultShell,
  describePlatform,
  exeSuffix,
  isMacOS,
  isWindows,
  pathWithDirectory,
} from '../src/platform.ts';

describe('platform abstraction', () => {
  test('hanya satu dari isMacOS / isWindows yang benar', () => {
    expect(isMacOS !== isWindows).toBe(true);
  });

  test('dataDir mengikuti konvensi OS', () => {
    const dir = dataDir();
    expect(dir.endsWith('sentry-bot')).toBe(true);
    if (isWindows) {
      expect(dir).toContain('AppData');
    } else {
      expect(dir).toContain('Library/Application Support');
    }
  });

  test('exeSuffix sesuai OS', () => {
    expect(exeSuffix()).toBe(isWindows ? '.exe' : '');
  });

  test('defaultShell menunjuk shell yang benar', () => {
    const shell = defaultShell();
    if (isWindows) {
      expect(shell.shell.toLowerCase()).toContain('.exe');
    } else {
      expect(shell.shell.startsWith('/bin/')).toBe(true);
    }
  });

  test('pathWithDirectory menaruh folder baru paling depan', () => {
    const result = pathWithDirectory('/extra/dir', '/usr/bin:/bin');
    const separator = isWindows ? ';' : ':';
    expect(result).toBe(`/extra/dir${separator}/usr/bin:/bin`);
  });

  test('pathWithDirectory aman saat PATH kosong', () => {
    expect(pathWithDirectory('/only', '')).toBe('/only');
  });

  test('describePlatform mengembalikan label manusiawi', () => {
    expect(['macOS', 'Windows']).toContain(describePlatform());
  });
});
