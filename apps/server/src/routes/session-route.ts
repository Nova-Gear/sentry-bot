/** Route sesi chat: daftar, detail, buat, pilih, hapus. */
import type { SessionDetail, SessionSummary } from '@sentry-bot/shared-types';

import { getActiveSessionId, setActiveSessionId } from '../store/active-session.ts';
import {
  createSession,
  deleteSession,
  getSession,
  listSessions,
  redoLastTurn,
  undoLastTurn,
} from '../store/session-store.ts';
import { clearSnapshots } from '../tools/snapshots.ts';
import { badRequest, notFound, ok } from './respond.ts';

export function list(): Response {
  return ok<{ sessions: readonly SessionSummary[]; activeId: string | null }>({
    sessions: listSessions(),
    activeId: getActiveSessionId(),
  });
}

export function detail(url: URL): Response {
  const id = url.searchParams.get('id');
  if (id === null || id.length === 0) {
    return badRequest('Parameter "id" wajib diisi');
  }
  const session = getSession(id);
  if (session === null) {
    return notFound(`Sesi ${id}`);
  }
  return ok<SessionDetail>(session);
}

/** Buat sesi dan langsung jadikan aktif. */
export function create(): Response {
  const session = createSession();
  setActiveSessionId(session.id);
  return ok<SessionDetail>(session);
}

/** Pilih sesi aktif berdasarkan parameter `id`. */
export function activate(url: URL): Response {
  const id = url.searchParams.get('id');
  if (id === null || id.length === 0) {
    return badRequest('Parameter "id" wajib diisi');
  }
  if (getSession(id) === null) {
    return notFound(`Sesi ${id}`);
  }
  setActiveSessionId(id);
  return ok({ activeId: id });
}

export function remove(url: URL): Response {
  const id = url.searchParams.get('id');
  if (id === null || id.length === 0) {
    return badRequest('Parameter "id" wajib diisi');
  }
  if (!deleteSession(id)) {
    return notFound(`Sesi ${id}`);
  }
  clearSnapshots(id);
  if (getActiveSessionId() === id) {
    setActiveSessionId(null);
  }
  return ok({ removed: true });
}

/** POST /api/session/undo — batalkan turn terakhir. */
export function undo(url: URL): Response {
  const id = url.searchParams.get('id') ?? getActiveSessionId();
  if (id === null) {
    return badRequest('Tidak ada sesi aktif');
  }
  if (getSession(id) === null) {
    return notFound(`Sesi ${id}`);
  }
  try {
    const hasil = undoLastTurn(id);
    return ok({ ...hasil, sesi: getSession(id) });
  } catch (cause) {
    return badRequest(cause instanceof Error ? cause.message : 'gagal membatalkan');
  }
}

/** POST /api/session/redo — kembalikan turn yang dibatalkan. */
export function redo(url: URL): Response {
  const id = url.searchParams.get('id') ?? getActiveSessionId();
  if (id === null) {
    return badRequest('Tidak ada sesi aktif');
  }
  if (getSession(id) === null) {
    return notFound(`Sesi ${id}`);
  }
  try {
    const hasil = redoLastTurn(id);
    return ok({ ...hasil, sesi: getSession(id) });
  } catch (cause) {
    return badRequest(cause instanceof Error ? cause.message : 'gagal mengembalikan');
  }
}
