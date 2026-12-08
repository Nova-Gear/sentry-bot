import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Regresi: hermes v0.23.6 menolak start bila `gateway_state.json` menunjuk
 * proses yang sudah mati. Gateway kita harus membersihkannya sendiri.
 *
 * Kita tidak bisa memanggil private method, jadi kontrak diuji lewat perilaku
 * file setelah `start()` gagal cepat (port sengaja tidak valid).
 */
describe('gateway stale state', () => {
  const original = process.env['SENTRY_BOT_HERMES_HOME'];
  const dir = mkdtempSync(join(tmpdir(), 'sentry-gw-'));

  test('state basi (PID mati) dihapus sebelum start', async () => {
    process.env['SENTRY_BOT_HERMES_HOME'] = dir;
    const statePath = join(dir, 'gateway_state.json');
    // PID 999999 hampir pasti tidak ada.
    writeFileSync(statePath, JSON.stringify({ pid: 999999, gateway_state: 'running' }));

    const { GatewayProcess } = await import('../src/agent/gateway-process.ts');
    const gateway = new GatewayProcess({
      port: 0,
      apiKey: 'k',
      // Binari palsu: start akan gagal, tapi pembersihan state tetap terjadi.
      hermesBinary: '/usr/bin/false',
      logFile: join(dir, 'gw.log'),
      provider: 'deepseek',
      providerApiKey: null,
    });

    await gateway.start(800).catch(() => undefined);
    gateway.stop();

    expect(existsSync(statePath)).toBe(false);
  }, 15_000);

  test('state valid (PID hidup) tidak dihapus', async () => {
    process.env['SENTRY_BOT_HERMES_HOME'] = dir;
    const statePath = join(dir, 'gateway_state.json');
    writeFileSync(statePath, JSON.stringify({ pid: process.pid, gateway_state: 'running' }));

    const { GatewayProcess } = await import('../src/agent/gateway-process.ts');
    const gateway = new GatewayProcess({
      port: 0,
      apiKey: 'k',
      hermesBinary: '/usr/bin/false',
      logFile: join(dir, 'gw.log'),
      provider: 'deepseek',
      providerApiKey: null,
    });

    await gateway.start(500).catch(() => undefined);
    gateway.stop();

    expect(existsSync(statePath)).toBe(true);
  }, 15_000);

  test('file state rusak dibuang', async () => {
    process.env['SENTRY_BOT_HERMES_HOME'] = dir;
    mkdirSync(dir, { recursive: true });
    const statePath = join(dir, 'gateway_state.json');
    writeFileSync(statePath, 'bukan json');

    const { GatewayProcess } = await import('../src/agent/gateway-process.ts');
    const gateway = new GatewayProcess({
      port: 0,
      apiKey: 'k',
      hermesBinary: '/usr/bin/false',
      logFile: join(dir, 'gw.log'),
      provider: 'deepseek',
      providerApiKey: null,
    });

    await gateway.start(500).catch(() => undefined);
    gateway.stop();

    expect(existsSync(statePath)).toBe(false);

    rmSync(dir, { recursive: true, force: true });
    if (original === undefined) {
      delete process.env['SENTRY_BOT_HERMES_HOME'];
    } else {
      process.env['SENTRY_BOT_HERMES_HOME'] = original;
    }
  }, 15_000);
});
