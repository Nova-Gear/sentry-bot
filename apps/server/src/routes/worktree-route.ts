/** Route worktree git: daftar, buat, hapus, dan pakai sebagai folder kerja. */
import { ErrorCode } from '@sentry-bot/shared-types';

import { getActiveSessionId } from '../store/active-session.ts';
import { getSession } from '../store/session-store.ts';
import { workdirFor } from '../store/workdir-store.ts';
import {
  akarRepo,
  buatWorktree,
  daftarWorktreeDikelola,
  hapusWorktree,
  listWorktree,
  WorktreeError,
} from '../tools/worktree.ts';
import { badRequest, fail, ok } from './respond.ts';

/** Folder kerja sesi aktif, atau param `dir`. */
function folder(url: URL): string | null {
  const dir = url.searchParams.get('dir');
  if (dir !== null && dir.length > 0) return dir;
  const sessionId = url.searchParams.get('session') ?? getActiveSessionId();
  if (sessionId === null) return null;
  const sesi = getSession(sessionId);
  return sesi === null ? null : workdirFor(sesi.id);
}

/** GET /api/worktree?dir= — daftar worktree repositori folder tersebut. */
export async function list(url: URL): Promise<Response> {
  const kerja = folder(url);
  if (kerja === null) return badRequest('Tidak ada folder kerja');
  const akar = await akarRepo(kerja);
  if (akar === null) {
    return ok({ repo: null, worktrees: [], dikelola: daftarWorktreeDikelola() });
  }
  try {
    return ok({
      repo: akar,
      worktrees: await listWorktree(akar),
      dikelola: daftarWorktreeDikelola(),
    });
  } catch (cause) {
    return fail(
      ErrorCode.BadRequest,
      cause instanceof Error ? cause.message : 'gagal membaca worktree',
    );
  }
}

/** POST /api/worktree — buat worktree baru dari folder kerja. */
export async function buat(request: Request, url: URL): Promise<Response> {
  const kerja = folder(url);
  if (kerja === null) return badRequest('Tidak ada folder kerja');

  let body: { nama?: unknown };
  try {
    body = (await request.json()) as { nama?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }
  const nama = typeof body.nama === 'string' ? body.nama.trim() : '';
  if (nama.length === 0) return badRequest('Nama worktree wajib diisi');

  try {
    const info = await buatWorktree(kerja, nama);
    return ok({ worktree: info });
  } catch (cause) {
    if (cause instanceof WorktreeError) {
      return fail(ErrorCode.BadRequest, cause.message);
    }
    return fail(ErrorCode.BadRequest, 'gagal membuat worktree');
  }
}

/** DELETE /api/worktree?nama=&dir= — hapus worktree. */
export async function hapus(url: URL): Promise<Response> {
  const kerja = folder(url);
  if (kerja === null) return badRequest('Tidak ada folder kerja');
  const nama = url.searchParams.get('nama');
  if (nama === null || nama.length === 0) return badRequest('Parameter "nama" wajib diisi');
  try {
    return ok({ removed: await hapusWorktree(kerja, nama) });
  } catch (cause) {
    return fail(
      ErrorCode.BadRequest,
      cause instanceof Error ? cause.message : 'gagal menghapus worktree',
    );
  }
}
