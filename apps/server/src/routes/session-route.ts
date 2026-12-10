/** Route sesi chat: daftar, detail, buat, pilih, hapus. */
import type { SessionDetail, SessionSummary } from '@sentry-bot/shared-types';

import { pesanSesi } from '../agent/hermes-sessions.ts';
import { getActiveSessionId, setActiveSessionId } from '../store/active-session.ts';
import { getGateway } from '../store/runtime.ts';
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

/**
 * GET /api/sessions — daftar sesi untuk sidebar.
 *
 * Riwayat dan judul adalah milik hermes, tetapi sidebar tetap dilayani dari
 * indeks lokal agar aplikasi tetap bisa dibuka saat gateway mati. Indeks lokal
 * hanya berisi sesi yang dibuat aplikasi ini (id, judul tampilan, waktu), bukan
 * salinan percakapan.
 */
export function list(): Response {
  return ok<{ sessions: readonly SessionSummary[]; activeId: string | null }>({
    sessions: listSessions(),
    activeId: getActiveSessionId(),
  });
}

/**
 * GET /api/session/hermes — riwayat langsung dari hermes (sumber kebenaran).
 *
 * Aplikasi menyimpan `hermesSessionId` pada sesinya; riwayat sebenarnya ada di
 * hermes. Endpoint ini membacanya agar tampilan selalu sama dengan yang dilihat
 * model, termasuk tool call dan alasan berpikir.
 *
 * Bila gateway sedang mati, pemanggil memakai riwayat lokal (cache tampilan)
 * supaya sidebar tidak kosong.
 */
export async function hermesDetail(url: URL): Promise<Response> {
  const id = url.searchParams.get('id');
  if (id === null || id.length === 0) {
    return badRequest('Parameter "id" wajib diisi');
  }
  const session = getSession(id);
  if (session === null) {
    return notFound(`Sesi ${id}`);
  }
  const hermesSessionId = session.hermesSessionId;
  if (hermesSessionId === undefined || hermesSessionId.length === 0) {
    // Belum ada turn di hermes: pakai riwayat lokal.
    return ok<SessionDetail>(session);
  }
  const gateway = getGateway();
  if (gateway === null || gateway.status !== 'ready') {
    return ok<SessionDetail>(session);
  }
  try {
    const pesan = await pesanSesi(
      { port: gateway.options.port, apiKey: gateway.options.apiKey },
      hermesSessionId,
    );
    return ok({ session, hermesMessages: pesan });
  } catch {
    // Gateway gagal membaca: tetap layani dari cache lokal agar UI hidup.
    return ok<SessionDetail>(session);
  }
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
