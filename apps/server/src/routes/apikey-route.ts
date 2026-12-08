/** Route penyimpanan API key provider (keychain OS). */
import { loadConfig } from '../store/config-store.ts';
import { apiKeySource, deleteApiKey, hasApiKey, saveApiKey } from '../store/credentials.ts';
import { readHermesConfig, writeHermesConfig } from '../store/model-store.ts';
import { getGateway } from '../store/runtime.ts';
import { badRequest, ok } from './respond.ts';

interface SaveKeyBody {
  readonly apiKey?: unknown;
}

/**
 * POST /api/api-key — simpan key; nilai tidak pernah dikembalikan.
 *
 * Selain ke keychain, key ikut ditulis ke config hermes: gateway membaca
 * `api_key` dari sana, sehingga menyimpan key tanpa menulis ulang config
 * membuat gateway tetap memakai key lama/kosong.
 */
export async function save(request: Request): Promise<Response> {
  let body: SaveKeyBody;
  try {
    body = (await request.json()) as SaveKeyBody;
  } catch {
    return badRequest('Body harus JSON');
  }

  const value = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (value.length < 8) {
    return badRequest('API key terlalu pendek');
  }

  const stored = loadConfig();
  await saveApiKey(stored.provider, value);

  // Tulis ulang config hermes dengan key baru, lalu restart gateway di latar
  // (restart bisa >10 detik dan bila ditunggu koneksi request terputus).
  try {
    const hermes = readHermesConfig();
    writeHermesConfig({
      provider: hermes?.provider ?? stored.provider,
      model: hermes?.model ?? stored.model,
      baseUrl: hermes?.baseUrl ?? stored.baseUrl,
      maxTokens: stored.maxTokens,
      thinking: hermes?.thinking ?? stored.thinking,
      apiKey: value,
    });
    const gateway = getGateway();
    if (gateway !== null) {
      void gateway.reconfigure({ provider: stored.provider, providerApiKey: value });
    }
  } catch {
    // keychain sudah tersimpan; kegagalan menulis config dilaporkan lewat
    // status gateway di /api/config, bukan menggagalkan penyimpanan.
  }

  return ok({ apiKeySet: true });
}

/**
 * DELETE /api/api-key — hapus kunci dari keychain dan config hermes.
 * Gateway di-restart di latar agar langsung berhenti memakai kunci lama.
 */
export async function remove(): Promise<Response> {
  const stored = loadConfig();
  const terhapus = await deleteApiKey(stored.provider);
  if (!terhapus) {
    return badRequest('Gagal menghapus kunci');
  }
  try {
    const hermes = readHermesConfig();
    writeHermesConfig({
      provider: hermes?.provider ?? stored.provider,
      model: hermes?.model ?? stored.model,
      baseUrl: hermes?.baseUrl ?? stored.baseUrl,
      maxTokens: stored.maxTokens,
      thinking: hermes?.thinking ?? stored.thinking,
      maxTurns: stored.maxTurns,
      approvalMode: stored.approvalMode,
      apiKey: null,
    });
    const gateway = getGateway();
    if (gateway !== null) {
      void gateway.reconfigure({ provider: stored.provider, providerApiKey: null });
    }
  } catch {
    // kunci sudah dihapus dari keychain; kegagalan config dilaporkan lewat status.
  }
  return ok({ apiKeySet: false });
}

/** GET /api/api-key — hanya status, bukan nilainya. */
export async function status(): Promise<Response> {
  const provider = loadConfig().provider;
  return ok({
    apiKeySet: await hasApiKey(provider),
    source: await apiKeySource(provider),
  });
}
