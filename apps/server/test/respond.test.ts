import { describe, expect, test } from 'bun:test';

import { badRequest, notFound, ok } from '../src/routes/respond.ts';

describe('respond helper', () => {
  test('ok membungkus data dan status 200', async () => {
    const response = ok({ hello: 'world' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, data: { hello: 'world' } });
  });

  test('notFound memakai status 404 dan kode NOT_FOUND', async () => {
    const response = notFound('sesi');
    expect(response.status).toBe(404);
    const body = (await response.json()) as { ok: boolean; code: string; error: string };
    expect(body.ok).toBe(false);
    expect(body.code).toBe('NOT_FOUND');
    expect(body.error).toContain('sesi');
  });

  test('badRequest memakai status 400', () => {
    expect(badRequest('input salah').status).toBe(400);
  });
});
