/** Route lampiran & file workspace. */
import { statSync } from 'node:fs';

import { ErrorCode } from '@sentry-bot/shared-types';

import { getActiveSessionId } from '../store/active-session.ts';
import { getSession } from '../store/session-store.ts';
import { workdirFor } from '../store/workdir-store.ts';
import { AttachmentError, storeAttachment } from '../tools/attachments.ts';
import {
  type DirEntry,
  type FileContent,
  listDirectory,
  readWorkspaceFile,
  WorkspaceError,
  writeWorkspaceFile,
} from '../tools/workspace.ts';
import { badRequest, fail, ok } from './respond.ts';

interface StoredAttachment {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly path: string;
}

/**
 * POST /api/upload?session=<id>
 * Body: multipart/form-data dengan field `file`.
 */
export async function upload(request: Request, url: URL): Promise<Response> {
  const sessionId = url.searchParams.get('session');
  if (sessionId === null || getSession(sessionId) === null) {
    return badRequest('Parameter "session" tidak valid');
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return badRequest('Body harus multipart/form-data');
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    return badRequest('Field "file" wajib diisi');
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const stored = storeAttachment(sessionId, file.name, bytes);
    const payload: StoredAttachment = {
      id: stored.id,
      name: stored.name,
      size: stored.size,
      path: stored.path,
    };
    return ok(payload);
  } catch (cause) {
    if (cause instanceof AttachmentError) {
      return badRequest(cause.message);
    }
    throw cause;
  }
}

/** GET /api/files?path=... — daftar folder atau isi file di workdir. */
export function files(url: URL): Response {
  const raw = url.searchParams.get('path') ?? '';
  const root = workdirFor(getActiveSessionId());

  try {
    if (raw.length === 0 || raw.endsWith('/')) {
      const entries = listDirectory(root, raw);
      return ok<{ kind: 'dir'; root: string; entries: readonly DirEntry[] }>({
        kind: 'dir',
        root,
        entries,
      });
    }

    const content: FileContent = readWorkspaceFile(root, raw);
    // `mtime` dipakai editor untuk mendeteksi perubahan di disk saat menyimpan.
    const full = `${root}/${content.path}`;
    const mtime = statSync(full).mtimeMs;
    return ok<{ kind: 'file'; file: FileContent; mtime: number }>({
      kind: 'file',
      file: content,
      mtime,
    });
  } catch (cause) {
    if (cause instanceof WorkspaceError) {
      // Pesan dari WorkspaceError sudah lengkap ("File tidak ditemukan").
      return cause.message.includes('tidak ditemukan')
        ? fail(ErrorCode.NotFound, cause.message)
        : fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}

interface SaveBody {
  readonly path?: unknown;
  readonly content?: unknown;
  readonly expectedMtime?: unknown;
}

/** POST /api/files — simpan isi file di dalam workspace. */
export async function save(request: Request): Promise<Response> {
  const root = workdirFor(getActiveSessionId());

  let body: SaveBody;
  try {
    body = (await request.json()) as SaveBody;
  } catch {
    return badRequest('Body harus JSON');
  }

  const path = typeof body.path === 'string' ? body.path : '';
  const content = typeof body.content === 'string' ? body.content : null;
  if (path.length === 0) {
    return badRequest('Field "path" wajib diisi');
  }
  if (content === null) {
    return badRequest('Field "content" harus string');
  }

  const expectedMtime = typeof body.expectedMtime === 'number' ? body.expectedMtime : undefined;

  try {
    const result = writeWorkspaceFile(
      root,
      path,
      content,
      expectedMtime === undefined ? {} : { expectedMtime },
    );
    const full = `${root}/${result.path}`;
    return ok({ ...result, mtime: statSync(full).mtimeMs });
  } catch (cause) {
    if (cause instanceof WorkspaceError) {
      return cause.message.includes('tidak ditemukan')
        ? fail(ErrorCode.NotFound, cause.message)
        : fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}
