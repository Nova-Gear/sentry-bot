/** Route workdir per sesi & diff file. */
import { ErrorCode } from '@sentry-bot/shared-types';

import { getActiveSessionId } from '../store/active-session.ts';
import { setWorkdirFor, siapkanWorkdir, WorkdirError, workdirFor } from '../store/workdir-store.ts';
import { type DiffLine, diffLines, diffStats } from '../tools/diff.ts';
import { ensureSnapshot, readSnapshot } from '../tools/snapshots.ts';
import { readWorkspaceFile, WorkspaceError } from '../tools/workspace.ts';
import { badRequest, fail, ok } from './respond.ts';

function sessionFrom(url: URL): string | null {
  const fromQuery = url.searchParams.get('session');
  return fromQuery !== null && fromQuery.length > 0 ? fromQuery : getActiveSessionId();
}

/** GET /api/workdir?session= — folder kerja efektif. */
export function getWorkdir(url: URL): Response {
  const sessionId = sessionFrom(url);
  return ok({ sessionId, workdir: workdirFor(sessionId) });
}

/** POST /api/workdir?session= — ubah folder kerja sesi. */
export async function setWorkdir(request: Request, url: URL): Promise<Response> {
  const sessionId = sessionFrom(url);
  if (sessionId === null) {
    return badRequest('Sesi aktif tidak ada');
  }

  let body: { path?: unknown };
  try {
    body = (await request.json()) as { path?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }

  const path = typeof body.path === 'string' ? body.path : '';
  // `create: true` dipakai dialog "Chat baru": folder yang belum ada dibuatkan,
  // bukan ditolak. Tanpa ini folder baru gagal dipasang tanpa pesan yang jelas.
  const buat = (body as { create?: unknown }).create === true;
  try {
    if (buat && path.trim().length > 0) {
      siapkanWorkdir(path);
    }
    const workdir = setWorkdirFor(sessionId, path);
    return ok({ sessionId, workdir });
  } catch (cause) {
    if (cause instanceof WorkdirError) {
      return fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}

/**
 * GET /api/diff?session=&path=
 *
 * Membandingkan snapshot awal (saat file pertama dibuka di sesi ini) dengan
 * isi terkini di disk.
 */
export function diff(url: URL): Response {
  const sessionId = sessionFrom(url);
  const path = url.searchParams.get('path') ?? '';

  if (sessionId === null) {
    return badRequest('Sesi aktif tidak ada');
  }
  if (path.length === 0) {
    return badRequest('Parameter "path" wajib diisi');
  }

  const root = workdirFor(sessionId);

  try {
    const current = readWorkspaceFile(root, path);
    ensureSnapshot(
      sessionId,
      current.path,
      readSnapshot(sessionId, current.path) ?? current.content,
    );

    // Snapshot dibuat dari konten saat pertama dibaca; kalau baru dibuat maka
    // diff kosong (tidak ada perubahan).
    const before = readSnapshot(sessionId, current.path);
    if (before === null) {
      return ok({
        path: current.path,
        lines: [] as readonly DiffLine[],
        stats: { added: 0, removed: 0 },
        baseline: false,
      });
    }

    const lines = diffLines(before, current.content);
    return ok({ path: current.path, lines, stats: diffStats(lines), baseline: true });
  } catch (cause) {
    if (cause instanceof WorkspaceError) {
      // Pesan WorkspaceError sudah lengkap; hanya kode status yang perlu dipilih.
      return fail(
        cause.message.includes('tidak ditemukan') ? ErrorCode.NotFound : ErrorCode.BadRequest,
        cause.message,
      );
    }
    throw cause;
  }
}
