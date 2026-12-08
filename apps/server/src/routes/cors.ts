/**
 * Aturan CORS.
 *
 * Saat development, UI dilayani Vite di origin berbeda (5173) dari backend
 * (7683). Di Tauri, webview lokal juga memakai origin sendiri. Backend hanya
 * listen di loopback, jadi cukup mengizinkan origin lokal secara eksplisit —
 * bukan wildcard yang membuka semua situs.
 */
const ALLOWED_ORIGIN_PATTERN = /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|tauri:\/\/localhost)$/;

const BASE_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Access-Control-Max-Age': '600',
  Vary: 'Origin',
};

export function corsHeaders(origin: string | null): Record<string, string> {
  if (origin !== null && ALLOWED_ORIGIN_PATTERN.test(origin)) {
    return { ...BASE_HEADERS, 'Access-Control-Allow-Origin': origin };
  }
  return { ...BASE_HEADERS };
}

/** Preflight OPTIONS untuk origin lokal. */
export function handlePreflight(origin: string | null): Response {
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}

/** Tambahkan header CORS ke respons biasa. */
export function withCors(response: Response, origin: string | null): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(origin))) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
