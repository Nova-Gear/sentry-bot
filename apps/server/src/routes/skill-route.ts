/** Route skill (format OpenCode: folder berisi SKILL.md). */
import { ErrorCode } from '@sentry-bot/shared-types';

import { getActiveSessionId } from '../store/active-session.ts';
import { getSession, saveSession } from '../store/session-store.ts';
import { getSkill, hapusSkill, listSkills, simpanSkill } from '../store/skill-store.ts';
import { workdirFor } from '../store/workdir-store.ts';
import { badRequest, fail, ok } from './respond.ts';

function workdirSesi(url: URL): { sessionId: string | null; workdir: string | null } {
  const sessionId = url.searchParams.get('session') ?? getActiveSessionId();
  const sesi = sessionId === null ? null : getSession(sessionId);
  return {
    sessionId,
    workdir: sesi === null ? null : workdirFor(sesi.id),
  };
}

/** GET /api/skills — daftar skill + yang aktif pada sesi. */
export function list(url: URL): Response {
  const { sessionId, workdir } = workdirSesi(url);
  const sesi = sessionId === null ? null : getSession(sessionId);
  return ok({
    skills: listSkills(workdir),
    active: sesi?.skillIds ?? [],
  });
}

interface SimpanBody {
  readonly id?: unknown;
  readonly description?: unknown;
  readonly body?: unknown;
}

/** POST /api/skills — buat/ganti skill global. */
export async function simpan(request: Request): Promise<Response> {
  let body: SimpanBody;
  try {
    body = (await request.json()) as SimpanBody;
  } catch {
    return badRequest('Body harus JSON');
  }
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  const isi = typeof body.body === 'string' ? body.body.trim() : '';
  if (id.length === 0) return badRequest('Nama skill wajib diisi');
  if (isi.length === 0) return badRequest('Isi skill wajib diisi');

  try {
    const path = simpanSkill({
      id,
      description: typeof body.description === 'string' ? body.description : '',
      body: isi,
    });
    return ok({ path, skills: listSkills(null) });
  } catch (cause) {
    return fail(ErrorCode.BadRequest, cause instanceof Error ? cause.message : 'gagal menyimpan');
  }
}

/** DELETE /api/skills?name= — hapus skill global. */
export function hapus(url: URL): Response {
  const nama = url.searchParams.get('name');
  if (nama === null || nama.length === 0) {
    return badRequest('Parameter "name" wajib diisi');
  }
  if (!hapusSkill(nama)) {
    return fail(ErrorCode.NotFound, `Skill ${nama} tidak ditemukan`);
  }
  return ok({ removed: true, skills: listSkills(null) });
}

/** POST /api/skills/active?session= — aktifkan/matikan skill pada sesi. */
export async function aktif(request: Request, url: URL): Promise<Response> {
  const { sessionId, workdir } = workdirSesi(url);
  if (sessionId === null) return badRequest('Tidak ada sesi aktif');
  const sesi = sessionId === null ? null : getSession(sessionId);
  if (sesi === null) return badRequest('Sesi tidak ditemukan');

  let body: { skillIds?: unknown };
  try {
    body = (await request.json()) as { skillIds?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }
  if (!Array.isArray(body.skillIds)) {
    return badRequest('Field "skillIds" harus array');
  }
  const ids = body.skillIds.map(String);
  for (const id of ids) {
    if (getSkill(id, workdir) === null) {
      return fail(ErrorCode.NotFound, `Skill ${id} tidak ditemukan`);
    }
  }

  const { skillIds: _lama, ...tanpa } = sesi;
  saveSession(ids.length === 0 ? tanpa : { ...tanpa, skillIds: ids });
  return ok({ active: ids });
}
