/**
 * Ringkas percakapan (slash `/compact` dan **auto-compact**).
 *
 * Konteks model punya batas. Ketika percakapan panjang, riwayat lama diganti satu
 * ringkasan sehingga sesi bisa lanjut tanpa kehilangan arah. Ringkasan dibuat
 * model itu sendiri (lewat gateway) agar menangkap keputusan penting.
 */
import { ErrorCode } from '@sentry-bot/shared-types';
import { humanizeError } from '../agent/error-message.ts';
import { startRun, streamRunEvents } from '../agent/run-client.ts';
import { getActiveSessionId } from '../store/active-session.ts';
import { loadConfig } from '../store/config-store.ts';
import { getGateway } from '../store/runtime.ts';
import { getSession, saveSession } from '../store/session-store.ts';
import { badRequest, fail, ok } from './respond.ts';

const INSTRUKSI =
  'Ringkas percakapan ini untuk melanjutkan pekerjaan. Pertahankan: tujuan user, ' +
  'keputusan yang sudah diambil, nama file/fungsi penting, dan hal yang belum ' +
  'selesai. Tulis padat dalam poin-poin, maksimal 20 poin. Jangan menambah info baru.';

export interface HasilRingkas {
  readonly ringkasan: string;
  readonly dipangkas: number;
}

/**
 * Ringkas satu sesi. Melempar Error berisi pesan yang bisa ditampilkan.
 *
 * Dipisah dari route agar bisa dipakai otomatis (auto-compact) sebelum turn.
 */
export async function ringkasSesi(sessionId: string): Promise<HasilRingkas> {
  const session = getSession(sessionId);
  if (session === null) {
    throw new Error(`Sesi ${sessionId} tidak ditemukan`);
  }
  if (session.messages.length < 2) {
    throw new Error('Percakapan terlalu pendek untuk diringkas');
  }

  const gateway = getGateway();
  if (gateway === null || gateway.status !== 'ready') {
    throw new Error('Gateway belum siap');
  }

  const transkrip = session.messages
    .map((m) => {
      const teks = m.blocks.map((b) => (b.type === 'text' ? b.text : '')).join(' ').trim();
      return `${m.role === 'user' ? 'User' : 'Assistant'}: ${teks}`;
    })
    .join('\n')
    .slice(0, 200_000);

  const config = loadConfig();
  const opts = { port: gateway.options.port, apiKey: gateway.options.apiKey };

  let ringkasan = '';
  const runId = await startRun(
    {
      ...opts,
      model: config.model,
      previousResponseId: null,
      text: `${INSTRUKSI}\n\n--- transkrip ---\n${transkrip}`,
      attachments: [],
    },
    AbortSignal.timeout(120_000),
  );
  await streamRunEvents(
    { ...opts, runId },
    (event) => {
      if (event.kind === 'text') ringkasan += event.delta;
      else if (event.kind === 'error') throw new Error(event.message);
    },
    AbortSignal.timeout(120_000),
  );

  const bersih = ringkasan.trim();
  if (bersih.length === 0) {
    throw new Error('Model tidak menghasilkan ringkasan');
  }

  const sekarang = Date.now();
  const sisa = session.messages.slice(-1);
  saveSession({
    ...session,
    messages: [
      {
        id: crypto.randomUUID(),
        role: 'system',
        blocks: [{ type: 'text', text: `Ringkasan percakapan sebelumnya:\n${bersih}` }],
        createdAt: sekarang,
      },
      ...sisa,
    ],
    activity: session.activity.slice(-5),
    updatedAt: sekarang,
  });

  return { ringkasan: bersih, dipangkas: session.messages.length - sisa.length };
}

/** POST /api/session/compact — ringkas percakapan sesi. */
export async function compact(request: Request): Promise<Response> {
  let body: { session?: unknown } = {};
  try {
    body = (await request.json()) as { session?: unknown };
  } catch {
    // body opsional
  }

  const sessionId =
    typeof body.session === 'string' && body.session.length > 0
      ? body.session
      : getActiveSessionId();
  if (sessionId === null) {
    return badRequest('Tidak ada sesi aktif');
  }
  if (getSession(sessionId) === null) {
    return fail(ErrorCode.NotFound, `Sesi ${sessionId} tidak ditemukan`);
  }

  try {
    const hasil = await ringkasSesi(sessionId);
    return ok(hasil);
  } catch (cause) {
    return fail(
      ErrorCode.BadRequest,
      humanizeError(cause instanceof Error ? cause.message : String(cause)),
    );
  }
}
