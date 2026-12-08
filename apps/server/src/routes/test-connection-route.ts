/**
 * Route uji koneksi: kirim satu pesan pendek ke model aktif.
 *
 * Dipakai wizard setup agar user tahu provider + kunci benar-benar bekerja,
 * bukan hanya "tersimpan". Memakai gateway yang sama dengan chat, jadi hasilnya
 * mencerminkan kondisi sebenarnya.
 */
import { ErrorCode } from '@sentry-bot/shared-types';
import { humanizeError } from '../agent/error-message.ts';
import { startRun, streamRunEvents } from '../agent/run-client.ts';
import { loadConfig } from '../store/config-store.ts';
import { getGateway } from '../store/runtime.ts';
import { badRequest, fail, ok } from './respond.ts';

interface Body {
  readonly text?: unknown;
}

/** POST /api/test-connection — kirim satu pesan, kembalikan status + potongan jawaban. */
export async function test(request: Request): Promise<Response> {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return badRequest('Body harus JSON');
  }

  const gateway = getGateway();
  if (gateway === null || gateway.status !== 'ready') {
    return fail(ErrorCode.BadRequest, 'Gateway belum siap. Coba lagi setelah status "ready".');
  }

  const config = loadConfig();
  const text =
    typeof body.text === 'string' && body.text.trim().length > 0
      ? body.text.trim()
      : 'balas satu kata: OK';

  const opts = { port: gateway.options.port, apiKey: gateway.options.apiKey };
  let jawaban = '';
  try {
    const runId = await startRun(
      {
        ...opts,
        model: config.model,
        previousResponseId: null,
        text,
        attachments: [],
      },
      AbortSignal.timeout(60_000),
    );
    await streamRunEvents(
      { ...opts, runId },
      (event) => {
        if (event.kind === 'text') {
          jawaban += event.delta;
        } else if (event.kind === 'error') {
          throw new Error(event.message);
        }
      },
      AbortSignal.timeout(60_000),
    );
  } catch (cause) {
    return ok({
      ok: false,
      detail: humanizeError(cause instanceof Error ? cause.message : String(cause)),
    });
  }

  const bersih = jawaban.trim();
  if (bersih.length === 0) {
    // Jawaban kosong berarti provider menyelesaikan run tanpa teks — biasanya
    // kunci tidak valid. Jangan pernah dilaporkan "berhasil".
    return ok({
      ok: false,
      detail:
        'Provider selesai tanpa jawaban. Periksa kunci API dan nama model — kemungkinan ditolak.',
    });
  }
  return ok({ ok: true, detail: `Berhasil menjawab: ${bersih.slice(0, 80)}` });
}
