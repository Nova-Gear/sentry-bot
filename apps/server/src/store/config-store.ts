/**
 * Config aplikasi (model, thinking level, workdir).
 *
 * API key TIDAK disimpan di sini. Key disimpan di keychain OS melalui modul
 * terpisah, sehingga file config aman untuk dibaca/di-backup.
 */
import { join } from 'node:path';
import type { AgentMode, ApprovalMode, ThinkingLevel } from '@sentry-bot/shared-types';

import { dataDir } from '../platform.ts';
import { readJson, writeJson } from './json-file.ts';

export interface StoredConfig {
  model: string;
  provider: string;
  baseUrl: string;
  maxTokens: number;
  thinking: ThinkingLevel;
  workdir: string;
  /** Endpoint kustom saat provider = 'custom'. */
  customBaseUrl: string;
  customModel: string;
  /** Perilaku agent: 'build' boleh mengubah file, 'plan' hanya membaca. */
  agentMode: AgentMode;
  /** Batas langkah (tool call) per turn. */
  maxTurns: number;
  /** Kapan agent harus meminta izin sebelum menjalankan tool. */
  approvalMode: ApprovalMode;
  /**
   * Persona yang dipakai otomatis oleh chat BARU.
   *
   * Sebelumnya persona hanya disimpan per sesi; membuat chat baru selalu
   * menghasilkan `personaId: null` sehingga persona "hilang" setiap ganti chat.
   */
  defaultPersonaId: string | null;
}

const DEFAULTS: StoredConfig = {
  model: process.env['SENTRY_BOT_DEFAULT_MODEL'] ?? 'deepseek-v4-pro',
  provider: 'deepseek',
  baseUrl: process.env['SENTRY_BOT_DEFAULT_BASE_URL'] ?? 'https://api.deepseek.com/v1',
  maxTokens: 16_384,
  thinking: 'medium',
  workdir: '',
  customBaseUrl: '',
  customModel: '',
  agentMode: 'build',
  maxTurns: 150,
  approvalMode: 'manual',
  defaultPersonaId: null,
};

/** Pilihan yang sah; dipakai route untuk validasi. */
export const AGENT_MODES: readonly AgentMode[] = ['build', 'plan'];
export const APPROVAL_MODES: readonly ApprovalMode[] = ['manual', 'smart', 'yolo'];
export const MAX_TURNS_RANGE = { min: 1, max: 500 } as const;

export function configPath(): string {
  return join(dataDir(), 'config.json');
}

let cache: StoredConfig | null = null;

export function loadConfig(): StoredConfig {
  if (cache !== null) {
    return cache;
  }

  const stored = readJson<Partial<StoredConfig>>(configPath());
  cache = {
    ...DEFAULTS,
    ...stored,
    workdir: stored?.workdir && stored.workdir.length > 0 ? stored.workdir : dataDir(),
  };
  return cache;
}

export function saveConfig(patch: Partial<StoredConfig>): StoredConfig {
  const next: StoredConfig = { ...loadConfig(), ...patch };
  writeJson(configPath(), next);
  cache = next;
  return next;
}

/** Hanya untuk test — paksa config dibaca ulang dari disk. */
export function resetConfigCache(): void {
  cache = null;
}
