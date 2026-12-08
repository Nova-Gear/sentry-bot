/** Bentuk standar respons error dari REST API. */
export interface ApiError {
  readonly ok: false;
  readonly error: string;
  readonly code: string;
}

/** Bentuk standar respons sukses dari REST API. */
export interface ApiSuccess<T> {
  readonly ok: true;
  readonly data: T;
}

export type ApiResult<T> = ApiSuccess<T> | ApiError;

/** Kode error yang dipakai backend. */
export const ErrorCode = {
  BadRequest: 'BAD_REQUEST',
  NotFound: 'NOT_FOUND',
  Internal: 'INTERNAL',
  Unauthorized: 'UNAUTHORIZED',
  EngineUnavailable: 'ENGINE_UNAVAILABLE',
} as const;

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];
