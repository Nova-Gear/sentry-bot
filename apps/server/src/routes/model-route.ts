/**
 * Route model, thinking level, dan endpoint kustom.
 *
 * Semua perubahan menulis config hermes lalu me-restart gateway, karena
 * hermes hanya membaca model & reasoning saat start (bukan per request).
 */
import { ErrorCode, type ModelInfo, type ThinkingLevel } from '@sentry-bot/shared-types';
import { loadConfig, saveConfig } from '../store/config-store.ts';
import { resolveApiKey, saveApiKey } from '../store/credentials.ts';
import {
  type ActiveModel,
  findPreset,
  isThinkingLevel,
  MODEL_PRESETS,
  ModelError,
  readHermesConfig,
  writeHermesConfig,
} from '../store/model-store.ts';
import { getGateway } from '../store/runtime.ts';
import { setGatewayStatus } from './config-route.ts';
import { badRequest, fail, ok } from './respond.ts';

/** Nilai efektif model + thinking dari config hermes (fallback config app). */
function effective(): ActiveModel & { thinking: ThinkingLevel } {
  const stored = loadConfig();
  return (
    readHermesConfig() ?? {
      provider: stored.provider,
      model: stored.model,
      baseUrl: stored.baseUrl,
      thinking: stored.thinking,
    }
  );
}

/** Terapkan perubahan ke config hermes + app, lalu restart gateway. */
async function applyAndRestart(
  provider: string,
  model: string,
  baseUrl: string,
  thinking: ThinkingLevel,
): Promise<{ restarted: boolean; active: ActiveModel; thinking: ThinkingLevel }> {
  const stored = loadConfig();

  try {
    // Key harus sudah diketahui SEBELUM menulis config: gateway membaca
    // `api_key` dari config hermes, bukan dari keychain.
    const providerApiKey = await resolveApiKey(provider);
    writeHermesConfig({
      provider,
      model,
      baseUrl,
      maxTokens: stored.maxTokens,
      thinking,
      apiKey: providerApiKey,
    });
  } catch (cause) {
    if (cause instanceof ModelError) {
      throw cause;
    }
    throw cause;
  }

  saveConfig({ provider, model, baseUrl, thinking });

  const gateway = getGateway();
  if (gateway === null) {
    return { restarted: false, active: { provider, model, baseUrl }, thinking };
  }

  // Provider bisa berubah → API key juga harus mengikuti.
  const providerKey = await resolveApiKey(provider);
  setGatewayStatus('starting');
  // Restart gateway bisa memakan puluhan detik (menunggu port bebas + start
  // ulang proses). Menunggunya di request membuat UI membeku. Jadi jalankan di
  // latar dan balas segera; status tetap terlihat lewat `gateway` di /api/config.
  void gateway
    .reconfigure({ provider, providerApiKey: providerKey })
    .then((ok) => setGatewayStatus(ok ? 'ready' : 'error'))
    .catch(() => setGatewayStatus('error'));

  return { restarted: true, active: { provider, model, baseUrl }, thinking };
}

/**
 * Ambil daftar model langsung dari `GET {baseUrl}/models` provider.
 *
 * Sebelumnya picker hanya menampilkan preset hard-code, sehingga model baru
 * (atau model khusus akun) tidak pernah muncul. Bila provider tidak mendukung
 * `/models` atau key belum ada, hasilnya kosong dan preset tetap dipakai.
 */
async function fetchProviderModels(
  baseUrl: string,
  apiKey: string | null,
): Promise<readonly { id: string; label: string; contextWindow?: number; maxOutputTokens?: number }[]> {
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/models`, {
      headers:
        apiKey === null
          ? { Accept: 'application/json' }
          : {
              Accept: 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      return [];
    }
    const payload = (await response.json()) as { data?: unknown };
    if (!Array.isArray(payload.data)) {
      return [];
    }
    return payload.data
      .map((item) => {
        const entry = item as {
          id?: unknown;
          name?: unknown;
          context_window?: unknown;
          max_output_tokens?: unknown;
        };
        if (typeof entry.id !== 'string' || entry.id.length === 0) {
          return null;
        }
        const label =
          typeof entry.name === 'string' && entry.name.length > 0 ? entry.name : entry.id;
        // Provider mengirim batas konteks; sebelumnya dibuang sehingga UI tidak
        // bisa menampilkan sisa context seperti harness lain.
        const context =
          typeof entry.context_window === 'number' && entry.context_window > 0
            ? entry.context_window
            : undefined;
        const output =
          typeof entry.max_output_tokens === 'number' && entry.max_output_tokens > 0
            ? entry.max_output_tokens
            : undefined;
        return {
          id: entry.id,
          label,
          ...(context === undefined ? {} : { contextWindow: context }),
          ...(output === undefined ? {} : { maxOutputTokens: output }),
        };
      })
      .filter(
        (item): item is {
          id: string;
          label: string;
          contextWindow?: number;
          maxOutputTokens?: number;
        } => item !== null,
      );
  } catch {
    return [];
  }
}

/** GET /api/models — model dari provider + preset cadangan. */
export async function list(): Promise<Response> {
  const state = effective();
  const apiKey = await resolveApiKey(state.provider);
  const dariProvider = await fetchProviderModels(state.baseUrl, apiKey);

  // Model nyata dari provider diprioritaskan; preset dipakai sebagai cadangan
  // agar picker tetap terisi saat provider tidak menyediakan `/models`.
  const presets = MODEL_PRESETS.map((preset) => ({
    provider: preset.provider,
    model: preset.model,
    label: preset.label,
    baseUrl: preset.baseUrl,
    isActive: preset.provider === state.provider && preset.model === state.model,
  }));

  const dariProviderSebagaiPreset = dariProvider.map((item) => ({
    provider: state.provider,
    model: item.id,
    label: item.label,
    baseUrl: state.baseUrl,
    isActive: item.id === state.model,
    // Batas konteks model aktif diteruskan ke UI.
    ...(item.contextWindow === undefined && item.maxOutputTokens === undefined
      ? {}
      : {
          contextWindow: item.contextWindow,
          maxOutputTokens: item.maxOutputTokens,
        }),
  }));

  // Hanya tawarkan model yang BENAR-BENAR bisa dipakai: provider lain tanpa
  // kunci tersimpan hanya menyesatkan (user memilih lalu ditolak saat chat).
  const presetLain = presets.filter(
    (p) => p.provider !== state.provider && p.provider !== 'custom',
  );
  const providerSiap: typeof presets = [];
  for (const pilihan of presetLain) {
    const key = await resolveApiKey(pilihan.provider);
    if (key !== null) {
      providerSiap.push(pilihan);
    }
  }

  const gabungan =
    dariProviderSebagaiPreset.length > 0
      ? [...dariProviderSebagaiPreset, ...providerSiap]
      : presets.filter((p) => p.provider === state.provider);

  const payload: ModelInfo = {
    active: { provider: state.provider, model: state.model, baseUrl: state.baseUrl },
    presets: gabungan,
  };
  return ok(payload);
}

interface ChangeBody {
  readonly provider?: unknown;
  readonly model?: unknown;
  readonly baseUrl?: unknown;
}

/** POST /api/models — ganti model aktif. */
export async function change(request: Request): Promise<Response> {
  let body: ChangeBody;
  try {
    body = (await request.json()) as ChangeBody;
  } catch {
    return badRequest('Body harus JSON');
  }

  const provider = typeof body.provider === 'string' ? body.provider.trim() : '';
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  if (provider.length === 0 || model.length === 0) {
    return badRequest('Field "provider" dan "model" wajib diisi');
  }

  const preset = findPreset(provider, model);
  const baseUrl =
    typeof body.baseUrl === 'string' && body.baseUrl.trim().length > 0
      ? body.baseUrl.trim()
      : (preset?.baseUrl ?? loadConfig().baseUrl);

  try {
    const result = await applyAndRestart(provider, model, baseUrl, effective().thinking);
    return ok(result);
  } catch (cause) {
    if (cause instanceof ModelError) {
      return fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}

/** GET /api/thinking — level aktif + daftar pilihan. */
export function getThinking(): Response {
  return ok({ active: effective().thinking, levels: THINKING_LEVEL_LIST });
}

const THINKING_LEVEL_LIST: readonly ThinkingLevel[] = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
];

/** POST /api/thinking — ubah level reasoning. */
export async function setThinking(request: Request): Promise<Response> {
  let body: { level?: unknown };
  try {
    body = (await request.json()) as { level?: unknown };
  } catch {
    return badRequest('Body harus JSON');
  }

  const level = typeof body.level === 'string' ? body.level.trim() : '';
  if (!isThinkingLevel(level)) {
    return badRequest(`Level "${level}" tidak valid. Pilihan: ${THINKING_LEVEL_LIST.join(', ')}`);
  }

  const state = effective();
  try {
    const result = await applyAndRestart(state.provider, state.model, state.baseUrl, level);
    // Bentuk respons disamakan dengan GET /api/thinking ({ active, levels })
    // supaya klien memakai satu kontrak, bukan dua bentuk berbeda.
    return ok({ active: result.thinking, levels: THINKING_LEVEL_LIST });
  } catch (cause) {
    if (cause instanceof ModelError) {
      return fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}

interface CustomBody {
  readonly baseUrl?: unknown;
  readonly model?: unknown;
  readonly apiKey?: unknown;
}

/**
 * POST /api/models/custom — pakai endpoint OpenAI-compatible di luar preset.
 * Body: { baseUrl, model, apiKey? }
 */
export async function setCustom(request: Request): Promise<Response> {
  let body: CustomBody;
  try {
    body = (await request.json()) as CustomBody;
  } catch {
    return badRequest('Body harus JSON');
  }

  const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : '';
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  if (baseUrl.length === 0 || model.length === 0) {
    return badRequest('Field "baseUrl" dan "model" wajib diisi');
  }
  if (!/^https?:\/\//.test(baseUrl)) {
    return badRequest('baseUrl harus diawali http:// atau https://');
  }

  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (apiKey.length > 0) {
    await saveApiKey('custom', apiKey);
  }

  try {
    const result = await applyAndRestart('custom', model, baseUrl, effective().thinking);
    return ok(result);
  } catch (cause) {
    if (cause instanceof ModelError) {
      return fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}

/**
 * Batas konteks model aktif untuk ditampilkan di UI.
 *
 * Provider menyediakan `context_window` di `GET /models`; nilai itu dipakai
 * langsung alih-alih angka karangan. Bila provider tidak menyediakannya,
 * hasilnya objek kosong (UI menyembunyikan indikatornya).
 */
export async function contextWindowFor(
  provider: string,
  model: string,
  baseUrl: string,
): Promise<{ contextWindow?: number }> {
  const apiKey = await resolveApiKey(provider);
  const daftar = await fetchProviderModels(baseUrl, apiKey);
  const cocok = daftar.find((item) => item.id === model);
  if (cocok?.contextWindow === undefined) {
    return {};
  }
  return { contextWindow: cocok.contextWindow };
}
