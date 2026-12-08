/** Route persona ("bots") dan pemilihannya per sesi. */
import { ErrorCode } from '@sentry-bot/shared-types';
import {
  createPersona,
  deletePersona,
  listPersonas,
  PersonaError,
  updatePersona,
} from '../store/persona-store.ts';
import { saveConfig } from '../store/config-store.ts';
import { getSession, saveSession } from '../store/session-store.ts';
import { badRequest, fail, ok } from './respond.ts';

/** GET /api/personas — daftar persona. */
export function list(): Response {
  return ok({ personas: listPersonas() });
}

interface CreateBody {
  readonly name?: unknown;
  readonly instructions?: unknown;
}

/** POST /api/personas — buat persona. */
export async function create(request: Request): Promise<Response> {
  let body: CreateBody;
  try {
    body = (await request.json()) as CreateBody;
  } catch {
    return badRequest('Body harus JSON');
  }

  const name = typeof body.name === 'string' ? body.name : '';
  const instructions = typeof body.instructions === 'string' ? body.instructions : '';

  try {
    return ok({ personas: createPersona(name, instructions) });
  } catch (cause) {
    if (cause instanceof PersonaError) {
      return fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}

interface UpdateBody {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly instructions?: unknown;
}

/** POST /api/personas/update — perbarui persona. */
export async function update(request: Request): Promise<Response> {
  let body: UpdateBody;
  try {
    body = (await request.json()) as UpdateBody;
  } catch {
    return badRequest('Body harus JSON');
  }

  const id = typeof body.id === 'string' ? body.id : '';
  if (id.length === 0) {
    return badRequest('Field "id" wajib diisi');
  }

  try {
    const personas = updatePersona(id, {
      ...(typeof body.name === 'string' ? { name: body.name } : {}),
      ...(typeof body.instructions === 'string' ? { instructions: body.instructions } : {}),
    });
    return ok({ personas });
  } catch (cause) {
    if (cause instanceof PersonaError) {
      return fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}

/** DELETE /api/personas?id= — hapus persona. */
export function remove(url: URL): Response {
  const id = url.searchParams.get('id');
  if (id === null || id.length === 0) {
    return badRequest('Parameter "id" wajib diisi');
  }
  try {
    return ok({ personas: deletePersona(id) });
  } catch (cause) {
    if (cause instanceof PersonaError) {
      return fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}

/** POST /api/personas/active?session= — pilih persona untuk sesi. */
export async function activate(request: Request, url: URL): Promise<Response> {
  const sessionId = url.searchParams.get('session');
  if (sessionId === null) {
    return badRequest('Parameter "session" wajib diisi');
  }
  const session = getSession(sessionId);
  if (session === null) {
    return badRequest('Sesi tidak ditemukan');
  }

  let body: { personaId?: unknown };
  try {
    body = (await request.json()) as { personaId?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }

  // `null` / string kosong = matikan persona.
  const raw = body.personaId;
  if (raw !== null && typeof raw !== 'string') {
    return badRequest('Field "personaId" harus string atau null');
  }
  const personaId = typeof raw === 'string' && raw.length > 0 ? raw : null;

  if (personaId !== null && !listPersonas().some((persona) => persona.id === personaId)) {
    return fail(ErrorCode.NotFound, 'Persona tidak ditemukan');
  }

  if (personaId === null) {
    // Memilih "tanpa persona" HARUS menghapus pilihan sebelumnya. Versi lama
    // hanya menulis field saat ada id, sehingga persona tetap aktif dan user
    // melihat pilihannya diabaikan.
    const { personaId: _removed, ...withoutPersona } = session;
    saveSession(withoutPersona);
  } else {
    saveSession({ ...session, personaId });
  }
  return ok({ sessionId, personaId });
}

/**
 * POST /api/personas/default — tetapkan persona yang dipakai chat berikutnya.
 *
 * Persona sebelumnya hanya per sesi sehingga setiap chat baru kehilangan
 * persona. Dengan default ini, chat baru otomatis memakai persona tersebut.
 */
export async function setDefault(request: Request): Promise<Response> {
  let body: { personaId?: unknown };
  try {
    body = (await request.json()) as { personaId?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }
  const raw = body.personaId;
  if (raw !== null && typeof raw !== 'string') {
    return badRequest('Field "personaId" harus string atau null');
  }
  const personaId = typeof raw === 'string' && raw.length > 0 ? raw : null;
  if (personaId !== null && !listPersonas().some((p) => p.id === personaId)) {
    return badRequest('Persona tidak ditemukan');
  }
  saveConfig({ defaultPersonaId: personaId });
  return ok({ defaultPersonaId: personaId });
}
