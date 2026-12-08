import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { handleHttp } from '../src/routes/router.ts';

let tempHome: string;
let originalAppData: string | undefined;

beforeAll(() => {
  tempHome = mkdtempSync(join(tmpdir(), 'sentry-bot-test-'));
  originalAppData = process.env['APPDATA'];
  process.env['APPDATA'] = tempHome;
});

afterAll(() => {
  if (originalAppData === undefined) {
    delete process.env['APPDATA'];
  } else {
    process.env['APPDATA'] = originalAppData;
  }
  rmSync(tempHome, { recursive: true, force: true });
});

describe('http router', () => {
  test('GET /api/health mengembalikan ok', async () => {
    const request = new Request('http://127.0.0.1:7683/api/health');
    const response = await handleHttp(request);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; data: { status: string } };
    expect(body.ok).toBe(true);
    expect(body.data.status).toBe('ok');
  });

  test('route tidak dikenal menghasilkan 404', async () => {
    const request = new Request('http://127.0.0.1:7683/api/tidak-ada');
    const response = await handleHttp(request);
    expect(response.status).toBe(404);
  });

  test('metode salah menghasilkan 400', async () => {
    const request = new Request('http://127.0.0.1:7683/api/health', { method: 'POST' });
    const response = await handleHttp(request);
    expect(response.status).toBe(400);
  });

  test('satu path dengan beberapa method tidak saling menutup', async () => {
    // Regresi: dulu route GET /api/session menolak POST karena dicocokkan dulu.
    const listRequest = new Request('http://127.0.0.1:7683/api/sessions');
    expect((await handleHttp(listRequest)).status).toBe(200);

    const createRequest = new Request('http://127.0.0.1:7683/api/session', { method: 'POST' });
    const created = await handleHttp(createRequest);
    expect(created.status).toBe(200);
    const body = (await created.json()) as { ok: boolean; data: { id: string } };
    expect(body.ok).toBe(true);
    expect(body.data.id.length).toBeGreaterThan(0);
  });

  test('method tidak valid menyebutkan method yang tersedia', async () => {
    const request = new Request('http://127.0.0.1:7683/api/session', { method: 'PUT' });
    const response = await handleHttp(request);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain('GET');
  });
});
