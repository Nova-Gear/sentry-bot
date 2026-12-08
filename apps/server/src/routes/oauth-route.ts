/** Route login OAuth provider. */
import {
  cancelLogin,
  hasAuthFile,
  isOAuthProvider,
  loginState,
  OAUTH_PROVIDERS,
  startLogin,
} from '../agent/oauth.ts';
import { badRequest, ok } from './respond.ts';

/** GET /api/oauth — status login + provider yang didukung. */
export function status(): Response {
  return ok({
    login: loginState(),
    authenticated: hasAuthFile(),
    providers: OAUTH_PROVIDERS,
  });
}

/** POST /api/oauth/start — mulai login satu provider. */
export async function start(request: Request): Promise<Response> {
  let body: { provider?: unknown };
  try {
    body = (await request.json()) as { provider?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }

  const provider = typeof body.provider === 'string' ? body.provider.trim() : '';
  if (!isOAuthProvider(provider)) {
    return badRequest(
      `Provider "${provider}" tidak didukung. Pilihan: ${OAUTH_PROVIDERS.join(', ')}`,
    );
  }

  if (loginState().status === 'waiting') {
    return badRequest('Login sedang berjalan');
  }

  void startLogin(provider);
  return ok({ started: true, provider });
}

/** POST /api/oauth/cancel — batalkan login. */
export function cancel(): Response {
  cancelLogin();
  return ok({ cancelled: true });
}
