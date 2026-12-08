/**
 * Helper kecil untuk membangun respons REST yang konsisten.
 * Semua handler memakai bentuk ini supaya frontend hanya perlu satu parser.
 */
import type { ApiError, ApiResult, ErrorCodeValue } from '@sentry-bot/shared-types';
import { ErrorCode } from '@sentry-bot/shared-types';

const STATUS_BY_CODE: Record<ErrorCodeValue, number> = {
  [ErrorCode.BadRequest]: 400,
  [ErrorCode.NotFound]: 404,
  [ErrorCode.Internal]: 500,
  [ErrorCode.Unauthorized]: 401,
  [ErrorCode.EngineUnavailable]: 503,
};

export function ok<T>(data: T): Response {
  const body: ApiResult<T> = { ok: true, data };
  return Response.json(body);
}

export function fail(code: ErrorCodeValue, error: string): Response {
  const body: ApiError = { ok: false, error, code };
  return Response.json(body, { status: STATUS_BY_CODE[code] });
}

export function notFound(what: string): Response {
  return fail(ErrorCode.NotFound, `${what} tidak ditemukan`);
}

export function badRequest(error: string): Response {
  return fail(ErrorCode.BadRequest, error);
}
