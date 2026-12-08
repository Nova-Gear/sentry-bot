import { describe, expect, test } from 'bun:test';

import { authFilePath, isOAuthProvider, parseLoginLine } from '../src/agent/oauth.ts';

/**
 * Parser output login adalah bagian paling rapuh (bergantung teks CLI),
 * jadi diuji terhadap beberapa format nyata dan variasi.
 */
describe('oauth login parser', () => {
  test('format device code resmi', () => {
    const parsed = parseLoginLine('  1. Open: https://portal.example.com/device');
    expect(parsed.url).toBe('https://portal.example.com/device');
  });

  test('baris kode user', () => {
    const parsed = parseLoginLine('  2. If prompted, enter code: AB12-CD34');
    expect(parsed.code).toBe('AB12-CD34');
  });

  test('baris dengan ANSI escape tetap terbaca', () => {
    const parsed = parseLoginLine('\u001b[94m  1. Open: https://x.dev/auth\u001b[0m');
    expect(parsed.url).toBe('https://x.dev/auth');
  });

  test('URL di akhir kalimat membuang tanda baca', () => {
    const parsed = parseLoginLine('Go here: https://x.dev/a).');
    expect(parsed.url).toBe('https://x.dev/a');
  });

  test('baris tanpa URL/kode tidak menghasilkan apa pun', () => {
    expect(parseLoginLine('waiting for approval…')).toEqual({});
    expect(parseLoginLine('')).toEqual({});
  });

  test('kode terlalu pendek diabaikan (hindari salah ambil kata)', () => {
    const parsed = parseLoginLine('enter code: ab');
    expect(parsed.code).toBeUndefined();
  });

  test('validasi provider', () => {
    expect(isOAuthProvider('nous')).toBe(true);
    expect(isOAuthProvider('anthropic')).toBe(true);
    expect(isOAuthProvider('deepseek')).toBe(false);
    expect(isOAuthProvider('')).toBe(false);
  });

  test('auth file berada di home hermes aplikasi', () => {
    expect(authFilePath().endsWith('auth.json')).toBe(true);
    expect(authFilePath()).toContain('sentry-bot');
  });
});

/**
 * `auth.json` bisa ada tapi KOSONG (providers: []) setelah login dibatalkan.
 * UI tidak boleh menganggap itu "sudah login".
 */
describe('deteksi kredensial', () => {
  test('file auth kosong = belum login', async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');

    const dir = mkdtempSync(join(tmpdir(), 'sentry-auth-'));
    const original = process.env['SENTRY_BOT_HERMES_HOME'];
    process.env['SENTRY_BOT_HERMES_HOME'] = dir;
    writeFileSync(join(dir, 'auth.json'), JSON.stringify({ providers: [] }));

    const { hasAuthFile } = await import('../src/agent/oauth.ts');
    expect(hasAuthFile()).toBe(false);

    writeFileSync(
      join(dir, 'auth.json'),
      JSON.stringify({ providers: { nous: { access_token: 'tok-123' } } }),
    );
    expect(hasAuthFile()).toBe(true);

    writeFileSync(join(dir, 'auth.json'), 'bukan json');
    expect(hasAuthFile()).toBe(false);

    rmSync(dir, { recursive: true, force: true });
    if (original === undefined) delete process.env['SENTRY_BOT_HERMES_HOME'];
    else process.env['SENTRY_BOT_HERMES_HOME'] = original;
  });

  test('baris sukses CLI dikenali', async () => {
    const { parseLoginLine } = await import('../src/agent/oauth.ts');
    // Baris sukses tidak mengandung URL/kode; pastikan parser tidak salah tangkap.
    expect(parseLoginLine('Login successful!')).toEqual({});
  });
});
