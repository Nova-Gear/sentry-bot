/**
 * Route plugins (deklaratif: instruksi + toolset, tanpa eksekusi kode).
 *
 * Berbeda dari OpenCode yang menjalankan modul JS/TS, plugin di sini hanya
 * menambah instruksi dan toolset sehingga tidak ada kode pihak ketiga yang
 * berjalan di mesin pengguna.
 */
import { ErrorCode } from '@sentry-bot/shared-types';

import { getActiveSessionId } from '../store/active-session.ts';
import {
  hapusPlugin,
  listPlugins,
  simpanPlugin,
  TOOLSET_PLUGIN_VALID,
} from '../store/plugin-store.ts';
import { getSession, saveSession } from '../store/session-store.ts';
import { workdirFor } from '../store/workdir-store.ts';
import { badRequest, fail, ok } from './respond.ts';

function konteks(url: URL): { sessionId: string | null; workdir: string | null } {
  const sessionId = url.searchParams.get('session') ?? getActiveSessionId();
  const sesi = sessionId === null ? null : getSession(sessionId);
  return { sessionId, workdir: sesi === null ? null : workdirFor(sesi.id) };
}

/** GET /api/plugins — daftar plugin + yang aktif pada sesi. */
export function list(url: URL): Response {
  const { sessionId, workdir } = konteks(url);
  const sesi = sessionId === null ? null : getSession(sessionId);
  return ok({
    plugins: listPlugins(workdir),
    active: sesi?.pluginIds ?? [],
    toolsets: TOOLSET_PLUGIN_VALID,
  });
}

interface Body {
  readonly id?: unknown;
  readonly description?: unknown;
  readonly toolsets?: unknown;
  readonly body?: unknown;
}

/** POST /api/plugins — buat/ganti plugin global. */
export async function simpan(request: Request): Promise<Response> {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return badRequest('Body harus JSON');
  }
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (id.length === 0) return badRequest('Nama plugin wajib diisi');
  const isi = typeof body.body === 'string' ? body.body.trim() : '';
  const toolsets = Array.isArray(body.toolsets) ? body.toolsets.map(String) : [];
  if (isi.length === 0 && toolsets.length === 0) {
    return badRequest('Plugin harus punya instruksi atau toolset');
  }
  try {
    const path = simpanPlugin({
      id,
      description: typeof body.description === 'string' ? body.description : '',
      toolsets,
      body: isi,
    });
    return ok({ path, plugins: listPlugins(null) });
  } catch (cause) {
    return fail(ErrorCode.BadRequest, cause instanceof Error ? cause.message : 'gagal menyimpan');
  }
}

/** DELETE /api/plugins?name= — hapus plugin global. */
export function hapus(url: URL): Response {
  const nama = url.searchParams.get('name');
  if (nama === null || nama.length === 0) {
    return badRequest('Parameter "name" wajib diisi');
  }
  if (!hapusPlugin(nama)) {
    return fail(ErrorCode.NotFound, `Plugin ${nama} tidak ditemukan`);
  }
  return ok({ removed: true, plugins: listPlugins(null) });
}

/** POST /api/plugins/active?session= — aktifkan/matikan plugin pada sesi. */
export async function aktif(request: Request, url: URL): Promise<Response> {
  const { sessionId, workdir } = konteks(url);
  if (sessionId === null) return badRequest('Tidak ada sesi aktif');
  const sesi = getSession(sessionId);
  if (sesi === null) return badRequest('Sesi tidak ditemukan');

  let body: { pluginIds?: unknown };
  try {
    body = (await request.json()) as { pluginIds?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }
  if (!Array.isArray(body.pluginIds)) {
    return badRequest('Field "pluginIds" harus array');
  }
  const ids = body.pluginIds.map(String);
  const tersedia = listPlugins(workdir).map((p) => p.id);
  for (const id of ids) {
    if (!tersedia.includes(id)) {
      return fail(ErrorCode.NotFound, `Plugin ${id} tidak ditemukan`);
    }
  }

  const { pluginIds: _lama, ...tanpa } = sesi;
  saveSession(ids.length === 0 ? tanpa : { ...tanpa, pluginIds: ids });
  return ok({ active: ids });
}
