/** Route metadata aplikasi & konfigurasi aktif. */
import type { AppConfig, GatewayStatus } from '@sentry-bot/shared-types';

import { detectEngine } from '../agent/hermes-engine.ts';
import { APP_SLUG } from '../platform.ts';
import { loadConfig } from '../store/config-store.ts';
import { apiKeySource, hasApiKey } from '../store/credentials.ts';
import { getGateway } from '../store/runtime.ts';
import { ok } from './respond.ts';
import { contextWindowFor } from './model-route.ts';

/** Diisi oleh entry saat gateway mulai/berhenti. */
let gatewayStatus: GatewayStatus = 'stopped';

/**
 * Tetapkan status gateway.
 *
 * Status di sini dan `GatewayProcess.status` harus selalu sama. Sebelumnya
 * keduanya bisa berbeda: config melaporkan `ready` (UI hijau) sementara chat
 * tetap menolak karena objek gateway masih `error`. Karena itu status yang
 * diset di sini juga ditulis ke objek gateway.
 */
export function setGatewayStatus(status: GatewayStatus): void {
  gatewayStatus = status;
  const gateway = getGateway();
  if (gateway !== null) {
    gateway.syncStatus(status);
  }
}

export async function getConfig(): Promise<Response> {
  const stored = loadConfig();
  const engine = await detectEngine();
  const apiKeyAvailable = await hasApiKey(stored.provider);
  const keySource = await apiKeySource(stored.provider);

  const config: AppConfig = {
    app: {
      name: 'Sentry Bot',
      slug: APP_SLUG,
      version: '0.1.0',
      platform: process.platform === 'win32' ? 'win32' : 'darwin',
      arch: process.arch === 'arm64' ? 'arm64' : 'x64',
    },
    model: {
      model: stored.model,
      provider: stored.provider,
      baseUrl: stored.baseUrl,
      apiKeySet: apiKeyAvailable,
      apiKeySource: keySource,
      ...(await contextWindowFor(stored.provider, stored.model, stored.baseUrl)),
      maxTokens: stored.maxTokens,
    },
    thinking: stored.thinking,
    workdir: stored.workdir,
    engine,
    gateway: gatewayStatus,
    agentMode: stored.agentMode,
    maxTurns: stored.maxTurns,
    approvalMode: stored.approvalMode,
    defaultPersonaId: stored.defaultPersonaId,
  };

  return ok(config);
}
