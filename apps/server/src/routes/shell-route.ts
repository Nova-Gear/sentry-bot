/**
 * Route `!perintah` — jalankan shell sekali di folder sesi tanpa model.
 *
 * Seperti `!git status` di OpenCode: keluaran langsung masuk ke riwayat sesi
 * sebagai hasil tool, sehingga model tidak dipanggil dan token tidak terpakai.
 */
import { ErrorCode } from '@sentry-bot/shared-types';

import { getActiveSessionId } from '../store/active-session.ts';
import { appendMessage, getSession } from '../store/session-store.ts';
import { workdirFor } from '../store/workdir-store.ts';
import { jalankanShell } from '../tools/shell-run.ts';
import { badRequest, ok } from './respond.ts';

interface Body {
  readonly perintah?: unknown;
  readonly session?: unknown;
}

/** POST /api/shell — jalankan perintah shell di folder kerja sesi. */
export async function jalankan(request: Request): Promise<Response> {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return badRequest('Body harus JSON');
  }

  const sessionId =
    typeof body.session === 'string' && body.session.length > 0
      ? body.session
      : getActiveSessionId();
  if (sessionId === null) return badRequest('Tidak ada sesi aktif');
  if (getSession(sessionId) === null) return badRequest('Sesi tidak ditemukan');

  const perintah = typeof body.perintah === 'string' ? body.perintah : '';
  if (perintah.trim().length === 0) return badRequest('Perintah kosong');

  const workdir = workdirFor(sessionId);
  const hasil = await jalankanShell(perintah, workdir);

  // Catat sebagai pesan user + hasil, tanpa memanggil model.
  const userId = crypto.randomUUID();
  appendMessage(sessionId, {
    id: userId,
    role: 'user',
    blocks: [{ type: 'text', text: `!${hasil.perintah}` }],
    createdAt: Date.now(),
  });
  appendMessage(
    sessionId,
    {
      id: crypto.randomUUID(),
      role: 'assistant',
      blocks: [
        {
          type: 'text',
          text:
            `$ ${hasil.perintah}\n` +
            `${hasil.keluaran.length > 0 ? hasil.keluaran : '(tanpa keluaran)'}` +
            `${hasil.terpotong ? '\n… (keluaran dipotong)' : ''}` +
            `\n(exit ${hasil.exitCode}, ${hasil.durasiMs} ms)`,
        },
      ],
      createdAt: Date.now(),
    },
    false,
  );

  return ok({ ...hasil, workdir });
}

/** GET /api/shell?session= — folder kerja yang akan dipakai (untuk UI). */
export function info(url: URL): Response {
  const sessionId = url.searchParams.get('session') ?? getActiveSessionId();
  if (sessionId === null) {
    return ok({ workdir: null });
  }
  return ok({ workdir: workdirFor(sessionId) });
}

/** Dipakai route lain bila perlu error bertipe. */
export const SHELL_ERROR = ErrorCode.BadRequest;
