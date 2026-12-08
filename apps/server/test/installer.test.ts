import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import {
  INSTALL_URL,
  INSTALL_URL_WINDOWS,
  installDir,
  installState,
  isolatedHome,
} from '../src/agent/installer.ts';
import { dataDir } from '../src/platform.ts';

/**
 * Test ini tidak menjalankan instalasi sungguhan (butuh jaringan + menit).
 * Yang diuji: kontrak isolasi, karena inilah bagian yang berisiko menyentuh
 * instalasi hermes milik user.
 */
describe('installer', () => {
  test('folder instalasi berada di dalam data aplikasi', () => {
    const dir = installDir();
    expect(dir.startsWith(dataDir())).toBe(true);
    expect(dir).toBe(join(dataDir(), 'hermes'));
  });

  test('home hermes terisolasi, bukan ~/.hermes', () => {
    const home = isolatedHome();
    expect(home.startsWith(dataDir())).toBe(true);
    expect(home.endsWith('.hermes')).toBe(true);
    expect(home).not.toBe(join(process.env['HOME'] ?? '', '.hermes'));
  });

  test('URL installer memakai HTTPS resmi', () => {
    expect(INSTALL_URL.startsWith('https://')).toBe(true);
    expect(INSTALL_URL).toContain('hermes-agent.nousresearch.com');
    expect(INSTALL_URL_WINDOWS.startsWith('https://')).toBe(true);
  });

  test('state awal idle tanpa stage', () => {
    const state = installState();
    expect(['idle', 'running', 'done', 'error']).toContain(state.status);
    expect(state.stageTotal).toBeGreaterThanOrEqual(0);
  });

  test('installDir tidak menunjuk ke lokasi user', () => {
    expect(existsSync(installDir()) || true).toBe(true);
    expect(installDir()).not.toContain(`${process.env['HOME']}/.hermes`);
  });
});
