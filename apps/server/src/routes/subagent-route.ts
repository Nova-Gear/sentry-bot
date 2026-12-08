/** Route subagent: jalankan agent mode `subagent` sebagai sesi anak. */
import { ErrorCode } from '@sentry-bot/shared-types';

import { jalankanSubagent, catatHasilSubagent } from '../agent/subagent.ts';
import { getActiveSessionId } from '../store/active-session.ts';
import { getAgent, listAgents } from '../store/agent-store.ts';
import { getSession } from '../store/session-store.ts';
import { workdirFor } from '../store/workdir-store.ts';
import { badRequest, fail, ok } from './respond.ts';

/** GET /api/subagents — agent yang BISA dijalankan sebagai subagent. */
export function list(url: URL): Response {
  const sessionId = url.searchParams.get('session') ?? getActiveSessionId();
  const workdir = sessionId === null ? null : workdirFor(sessionId);
  return ok({
    subagents: listAgents(workdir).filter((a) => a.mode !== 'primary'),
  });
}

interface Body {
  readonly agentId?: unknown;
  readonly tugas?: unknown;
  readonly session?: unknown;
}

/**
 * POST /api/subagents/run — jalankan subagent dan kembalikan laporannya.
 *
 * Subagent memakai konteks sendiri (tidak membawa riwayat induk), folder kerja
 * induk, dan permissions agent-nya. Hasilnya juga dicatat sebagai activity
 * pada sesi induk agar tetap terlihat di riwayat.
 */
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

  const agentId = typeof body.agentId === 'string' ? body.agentId.trim() : '';
  if (agentId.length === 0) return badRequest('Field "agentId" wajib diisi');
  const tugas = typeof body.tugas === 'string' ? body.tugas.trim() : '';
  if (tugas.length === 0) return badRequest('Field "tugas" wajib diisi');

  const workdir = workdirFor(sessionId);
  const agent = getAgent(agentId, workdir);
  if (agent === null) {
    return fail(ErrorCode.NotFound, `Agent ${agentId} tidak ditemukan`);
  }

  const hasil = await jalankanSubagent({ agent, tugas, workdir });
  catatHasilSubagent(sessionId, hasil);

  if (!hasil.sukses) {
    return fail(ErrorCode.BadRequest, hasil.error ?? 'subagent gagal');
  }
  return ok(hasil);
}
