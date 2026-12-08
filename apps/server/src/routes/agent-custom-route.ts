/** Route agent kustom (format OpenCode: berkas `.md` + frontmatter). */
import { ErrorCode } from '@sentry-bot/shared-types';

import {
  hapusAgent,
  listAgents,
  type AgentModeCustom,
  type AgentPermission,
  getAgent,
  simpanAgent,
} from '../store/agent-store.ts';
import { getActiveSessionId } from '../store/active-session.ts';
import { getSession, saveSession } from '../store/session-store.ts';
import { workdirFor } from '../store/workdir-store.ts';
import { badRequest, fail, ok } from './respond.ts';

/** Folder kerja sesi aktif (batas pencarian agent proyek). */
function workdirAktif(): string | null {
  const id = getActiveSessionId();
  if (id === null) return null;
  const sesi = getSession(id);
  return sesi === null ? null : workdirFor(id);
}

/** GET /api/agents — daftar agent global + proyek. */
export function list(url: URL): Response {
  const kerja = url.searchParams.get('workdir') ?? workdirAktif();
  return ok({ agents: listAgents(kerja) });
}

interface SimpanBody {
  readonly id?: unknown;
  readonly description?: unknown;
  readonly mode?: unknown;
  readonly model?: unknown;
  readonly system?: unknown;
  readonly permissions?: unknown;
}

/** POST /api/agents — buat/ganti agent global. */
export async function simpan(request: Request): Promise<Response> {
  let body: SimpanBody;
  try {
    body = (await request.json()) as SimpanBody;
  } catch {
    return badRequest('Body harus JSON');
  }

  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (id.length === 0) {
    return badRequest('Nama agent wajib diisi');
  }
  const system = typeof body.system === 'string' ? body.system.trim() : '';
  if (system.length === 0) {
    return badRequest('Instruksi (system prompt) wajib diisi');
  }
  const mode: AgentModeCustom =
    body.mode === 'subagent' || body.mode === 'all' ? body.mode : 'primary';
  const permissions = Array.isArray(body.permissions)
    ? (body.permissions as AgentPermission[])
    : [];

  try {
    const path = simpanAgent({
      id,
      description: typeof body.description === 'string' ? body.description : '',
      mode,
      model: typeof body.model === 'string' && body.model.length > 0 ? body.model : null,
      system,
      permissions,
    });
    return ok({ path, agents: listAgents(workdirAktif()) });
  } catch (cause) {
    return fail(ErrorCode.BadRequest, cause instanceof Error ? cause.message : 'gagal menyimpan');
  }
}

/** DELETE /api/agents?name= — hapus agent global. */
export function hapus(url: URL): Response {
  const nama = url.searchParams.get('name');
  if (nama === null || nama.length === 0) {
    return badRequest('Parameter "name" wajib diisi');
  }
  const path = getAgent(nama, workdirAktif())?.path ?? null;
  if (path === null) {
    return fail(ErrorCode.NotFound, `Agent ${nama} tidak ditemukan`);
  }
  return ok({ removed: hapusAgent(nama), agents: listAgents(workdirAktif()) });
}

/** POST /api/agents/active?session= — pilih agent untuk sesi (null = tanpa agent). */
export async function aktif(request: Request, url: URL): Promise<Response> {
  const sessionId = url.searchParams.get('session');
  if (sessionId === null) {
    return badRequest('Parameter "session" wajib diisi');
  }
  const session = getSession(sessionId);
  if (session === null) {
    return badRequest('Sesi tidak ditemukan');
  }

  let body: { agentId?: unknown };
  try {
    body = (await request.json()) as { agentId?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }

  const raw = body.agentId;
  if (raw !== null && typeof raw !== 'string') {
    return badRequest('Field "agentId" harus string atau null');
  }
  const agentId = raw === null || raw.length === 0 ? null : raw;
  if (agentId !== null && getAgent(agentId, workdirFor(sessionId)) === null) {
    return fail(ErrorCode.NotFound, `Agent ${agentId} tidak ditemukan`);
  }

  const { agentId: _lama, ...tanpaAgent } = session;
  saveSession(agentId === null ? tanpaAgent : { ...tanpaAgent, agentId });
  return ok({ agentId });
}
