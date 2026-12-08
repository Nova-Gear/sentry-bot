import { describe, expect, test } from 'bun:test';

import { startTerminal } from '../src/tools/terminal.ts';

/**
 * Uji terminal memakai PTY asli `Bun.Terminal`.
 * Test ini memastikan: proses benar-benar berjalan, output teralirkan, dan
 * state shell (variabel) bertahan — bukti ini sesi interaktif, bukan pipe.
 */
describe('terminal PTY', () => {
  test('menjalankan perintah dan mengalirkan output', async () => {
    let output = '';
    let exited = false;

    const handle = startTerminal({
      cwd: '/tmp',
      cols: 80,
      rows: 24,
      onData: (chunk) => {
        output += chunk;
      },
      onExit: () => {
        exited = true;
      },
    });

    // Tunggu shell siap, lalu jalankan perintah.
    await Bun.sleep(600);
    handle.write('echo SENTRY_PTY_OK\n');

    const deadline = Date.now() + 8000;
    while (!output.includes('SENTRY_PTY_OK') && Date.now() < deadline) {
      await Bun.sleep(100);
    }

    handle.kill();
    expect(output).toContain('SENTRY_PTY_OK');
    void exited;
  }, 20_000);

  test('state shell bertahan antar perintah (bukti PTY persisten)', async () => {
    let output = '';
    const handle = startTerminal({
      cwd: '/tmp',
      cols: 80,
      rows: 24,
      onData: (chunk) => {
        output += chunk;
      },
      onExit: () => undefined,
    });

    await Bun.sleep(600);
    handle.write('SENTRY_VAR=persist\n');
    await Bun.sleep(300);
    handle.write('echo "hasil:$SENTRY_VAR"\n');

    const deadline = Date.now() + 8000;
    while (!output.includes('hasil:persist') && Date.now() < deadline) {
      await Bun.sleep(100);
    }

    handle.kill();
    expect(output).toContain('hasil:persist');
  }, 20_000);
});
