/**
 * Route SOUL.md — persona milik hermes, diedit lewat UI.
 *
 * Tidak ada penyimpanan di sisi aplikasi: `GET` membaca berkas hermes dan
 * `PUT` menulisnya. Dengan begitu yang diubah di UI adalah system prompt yang
 * benar-benar dipakai model.
 */
import { bacaSoul, tulisSoul } from '../agent/soul.ts';
import { badRequest, fail, ok } from './respond.ts';
import { ErrorCode } from '@sentry-bot/shared-types';

/** GET /api/soul — isi SOUL.md yang dipakai hermes. */
export async function get(): Promise<Response> {
  try {
    return ok(await bacaSoul());
  } catch (cause) {
    return fail(
      ErrorCode.Internal,
      cause instanceof Error ? cause.message : 'gagal membaca SOUL.md',
    );
  }
}

/** POST /api/soul — tulis SOUL.md. Body: { text: string } */
export async function simpan(request: Request): Promise<Response> {
  let body: { text?: unknown };
  try {
    body = (await request.json()) as { text?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }
  if (typeof body.text !== 'string') {
    return badRequest('Field "text" harus string');
  }
  try {
    return ok(await tulisSoul(body.text));
  } catch (cause) {
    return fail(
      ErrorCode.Internal,
      cause instanceof Error ? cause.message : 'gagal menyimpan SOUL.md',
    );
  }
}
