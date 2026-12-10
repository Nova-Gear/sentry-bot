/** Route sesi chat: daftar, detail, buat, pilih, hapus. */
import type { SessionDetail, SessionSummary } from '@sentry-bot/shared-types';

import {
  daftarSesi,
  daftarSkill,
  detailSesi,
  hapusSesi,
  hitungAnak,
  pesanSesi,
  setPin,
  ubahJudul,
} from '../agent/hermes-sessions.ts';
import { getActiveSessionId, setActiveSessionId } from '../store/active-session.ts';
import { getGateway } from '../store/runtime.ts';
import {
  createSession,
  deleteSession,
  getSession,
  listSessions,
  redoLastTurn,
  saveSession,
  undoLastTurn,
} from '../store/session-store.ts';
import { clearSnapshots } from '../tools/snapshots.ts';
import { ErrorCode } from '@sentry-bot/shared-types';
import { badRequest, fail, notFound, ok } from './respond.ts';

/**
 * GET /api/sessions — daftar sesi untuk sidebar.
 *
 * Sumber kebenaran tetap hermes; daftar lokal adalah indeks tampilan agar
 * sidebar hidup saat gateway mati. Saat gateway siap, ringkasan diperkaya
 * dengan `model` dan `toolCount` milik hermes (LAYOUT.md §2, baris kedua),
 * tanpa menyimpannya sebagai data baru.
 */
export async function list(): Promise<Response> {
  const lokal = listSessions();
  const gateway = getGateway();
  const tanpaHermes = (): Response =>
    ok<{ sessions: readonly SessionSummary[]; activeId: string | null }>({
      sessions: lokal,
      activeId: getActiveSessionId(),
    });
  if (gateway === null || gateway.status !== 'ready') return tanpaHermes();

  try {
    // Peta: id sesi hermes -> ringkasan milik hermes.
    const daftar = await daftarSesi(
      { port: gateway.options.port, apiKey: gateway.options.apiKey },
      200,
      0,
    );
    const info = new Map(daftar.sessions.map((h) => [h.id, h]));

    const diperkaya: SessionSummary[] = lokal.map((ringkas) => {
      const detail = getSession(ringkas.id);
      const hermesId = detail?.hermesSessionId;
      const h = hermesId === undefined ? undefined : info.get(hermesId);
      if (h === undefined) return ringkas;
      return {
        ...ringkas,
        model: h.model,
        toolCount: h.tool_call_count,
      };
    });

    return ok<{ sessions: readonly SessionSummary[]; activeId: string | null }>({
      sessions: diperkaya,
      activeId: getActiveSessionId(),
    });
  } catch {
    return tanpaHermes();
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

export async function remove(url: URL): Promise<Response> {
  const id = url.searchParams.get('id');
  if (id === null || id.length === 0) {
    return badRequest('Parameter "id" wajib diisi');
  }
  // Riwayat dimiliki hermes: hapus di sana juga supaya tidak ada sesi yatim
  // yang masih muncul di `hermes sessions` setelah dihapus dari aplikasi.
  const sebelum = getSession(id);
  const hermesId = sebelum?.hermesSessionId;
  if (hermesId !== undefined && hermesId.length > 0) {
    const gateway = getGateway();
    if (gateway !== null && gateway.status === 'ready') {
      try {
        await hapusSesi({ port: gateway.options.port, apiKey: gateway.options.apiKey }, hermesId);
      } catch {
        // Gateway tidak bisa menghapus: sesi lokal tetap dihapus agar UI
        // konsisten; sisa di hermes tidak tampil di sidebar.
      }
    }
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

/**
 * POST /api/session/rename?id=…  body { title }
 *
 * Judul adalah milik hermes (ditampilkan di `hermes sessions list`), jadi
 * perubahan diteruskan ke sana sekaligus disimpan pada indeks lokal agar UI
 * langsung berubah tanpa menunggu gateway.
 */
export async function rename(request: Request, url: URL): Promise<Response> {
  const id = url.searchParams.get('id');
  if (id === null || id.length === 0) {
    return badRequest('Parameter "id" wajib diisi');
  }
  let body: { title?: unknown };
  try {
    body = (await request.json()) as { title?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length === 0) {
    return badRequest('Field "title" wajib diisi');
  }
  const sesi = getSession(id);
  if (sesi === null) {
    return notFound(`Sesi ${id}`);
  }
  const hermesId = sesi.hermesSessionId;
  if (hermesId !== undefined && hermesId.length > 0) {
    const gateway = getGateway();
    if (gateway !== null && gateway.status === 'ready') {
      try {
        await ubahJudul({ port: gateway.options.port, apiKey: gateway.options.apiKey }, hermesId, title);
      } catch {
        // gagal di hermes: judul lokal tetap disimpan agar UI konsisten
      }
    }
  }
  saveSession({ ...sesi, title, updatedAt: Date.now() });
  return ok({ id, title });
}

/** GET /api/hermes/skills — daftar skill milik hermes untuk panel Skill. */
export async function hermesSkills(): Promise<Response> {
  const gateway = getGateway();
  if (gateway === null || gateway.status !== 'ready') {
    return ok({ skills: [], offline: true });
  }
  try {
    const skills = await daftarSkill({ port: gateway.options.port, apiKey: gateway.options.apiKey });
    return ok({ skills, offline: false });
  } catch {
    return ok({ skills: [], offline: true });
  }
}

/**
 * POST /api/session/pin?id=…  body { pinned: boolean }
 *
 * Pin adalah milik hermes (`PATCH /api/sessions/{id}` → `pinned`), bukan
 * penanda lokal. Diteruskan agar tetap konsisten dengan `hermes sessions list`
 * dan lintas jendela aplikasi.
 */
export async function pin(request: Request, url: URL): Promise<Response> {
  const id = url.searchParams.get('id');
  if (id === null || id.length === 0) {
    return badRequest('Parameter "id" wajib diisi');
  }
  let body: { pinned?: unknown };
  try {
    body = (await request.json()) as { pinned?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }
  if (typeof body.pinned !== 'boolean') {
    return badRequest('Field "pinned" harus boolean');
  }
  const sesi = getSession(id);
  if (sesi === null) {
    return notFound(`Sesi ${id}`);
  }
  const hermesId = sesi.hermesSessionId;
  if (hermesId === undefined || hermesId.length === 0) {
    return badRequest('Sesi belum punya id hermes');
  }
  const gateway = getGateway();
  if (gateway === null || gateway.status !== 'ready') {
    return fail(ErrorCode.Internal, 'Mesin tidak terjangkau');
  }
  try {
    await setPin(
      { port: gateway.options.port, apiKey: gateway.options.apiKey },
      hermesId,
      body.pinned,
    );
    // Cermin lokal agar sidebar langsung menampilkannya; sumber kebenaran
    // tetap hermes.
    saveSession({ ...sesi, pinned: body.pinned, updatedAt: Date.now() });
    return ok({ id, pinned: body.pinned });
  } catch (cause) {
    return fail(ErrorCode.Internal, cause instanceof Error ? cause.message : 'gagal mengubah pin');
  }
}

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
    const opsi = { port: gateway.options.port, apiKey: gateway.options.apiKey };
    const pesan = await pesanSesi(opsi, hermesSessionId);
    // Data sesi dari hermes: biaya, token, jumlah tool (GAP.md §1).
    const info = await detailSesi(opsi, hermesSessionId);
    // Subagent: hanya bisa dihitung dari daftar (GAP.md P2), bukan timeline.
    let subagent = 0;
    try {
      const daftar = await daftarSesi(opsi, 200, 0);
      subagent = hitungAnak(daftar.sessions, hermesSessionId);
    } catch {
      subagent = 0;
    }
    return ok({ session, hermesMessages: pesan, hermesInfo: info, subagent });
  } catch {
    // Gateway gagal membaca: tetap layani dari cache lokal agar UI hidup.
    return ok<SessionDetail>(session);
  }
}
