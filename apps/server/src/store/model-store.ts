/**
 * Penyimpanan & pengubahan model aktif.
 *
 * Temuan penting dari implementasi hermes (`gateway/platforms/api_server.py`
 * dan `gateway/run.py`):
 *
 *  - Field `model` di body request hanya dipakai sebagai LABEL respons. Model
 *    yang benar-benar dipakai dibaca dari `config.yaml` saat gateway start.
 *  - `agent.reasoning_effort` menentukan level thinking. Nilai valid:
 *    "none", "minimal", "low", "medium", "high", "xhigh".
 *  - Provider `custom` + `base_url` memungkinkan endpoint OpenAI-compatible
 *    di luar preset.
 *
 * Karena itu menulis config = satu-satunya cara mengubah perilaku agent, dan
 * setiap perubahan harus diikuti restart gateway.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ApprovalMode, ThinkingLevel } from '@sentry-bot/shared-types';

import { hermesHome } from '../agent/gateway-process.ts';
import { toYaml } from '../util/yaml.ts';
import { listServers, type McpServer } from './mcp-store.ts';

export interface ActiveModel {
  readonly provider: string;
  readonly model: string;
  readonly baseUrl: string;
}

export interface ModelPreset extends ActiveModel {
  readonly label: string;
}

export interface HermesConfigInput {
  readonly provider: string;
  readonly model: string;
  readonly baseUrl: string;
  readonly maxTokens: number;
  readonly thinking: ThinkingLevel;
  /**
   * Kunci provider. Ditulis ke `config.yaml` hermes karena gateway membaca
   * key dari sana; tanpa ini gateway gagal dengan "Invalid gateway API key".
   */
  readonly apiKey?: string | null;
  /** Batas langkah per turn (default 150 bila tidak diisi). */
  readonly maxTurns?: number;
  /** Kebijakan persetujuan tool (default `manual`). */
  readonly approvalMode?: ApprovalMode;
  /**
   * Daftar server MCP yang harus ditulis. Bila diisi, dipakai langsung.
   * Penting untuk `mcp-store.persist`: tanpa ini `writeHermesConfig` membaca
   * `listServers()` dari file LAMA sehingga server baru/impor tidak tersimpan.
   */
  readonly servers?: readonly McpServer[];
}

export const MODEL_PRESETS: readonly ModelPreset[] = [
  {
    provider: 'deepseek',
    model: 'deepseek-v4-pro',
    baseUrl: 'https://api.deepseek.com/v1',
    label: 'DeepSeek V4 Pro',
  },
  {
    provider: 'deepseek',
    model: 'deepseek-v4-flash',
    baseUrl: 'https://api.deepseek.com/v1',
    label: 'DeepSeek V4 Flash',
  },
  {
    provider: 'openai',
    model: 'gpt-4o',
    baseUrl: 'https://api.openai.com/v1',
    label: 'OpenAI GPT-4o',
  },
  {
    provider: 'anthropic',
    model: 'claude-sonnet-4-20250514',
    baseUrl: 'https://api.anthropic.com/v1',
    label: 'Claude Sonnet 4',
  },
  {
    provider: 'openrouter',
    model: 'anthropic/claude-sonnet-4',
    baseUrl: 'https://openrouter.ai/api/v1',
    label: 'OpenRouter',
  },
];

/** Semua level thinking yang diterima hermes. */
export const THINKING_LEVELS: readonly ThinkingLevel[] = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
];

export class ModelError extends Error {}

export function hermesConfigPath(): string {
  return join(hermesHome(), 'config.yaml');
}

export function findPreset(provider: string, model: string): ModelPreset | undefined {
  return MODEL_PRESETS.find((item) => item.provider === provider && item.model === model);
}

export function isThinkingLevel(value: string): value is ThinkingLevel {
  return (THINKING_LEVELS as readonly string[]).includes(value);
}

/**
 * Tulis config hermes. Idempoten: argumen sama → isi file sama.
 * Tidak pernah menyentuh config global user (`~/.hermes`).
 */
/** Ambil `model.api_key` dari config hermes yang sudah ada (bila ada). */
function readExistingApiKey(): string | null {
  try {
    const raw = readFileSync(hermesConfigPath(), 'utf-8');
    const cocok = /^\s*api_key:\s*"?([^"\n]+?)"?\s*$/m.exec(raw);
    const nilai = cocok?.[1];
    return nilai === undefined ? null : nilai.trim();
  } catch {
    return null;
  }
}

export function writeHermesConfig(input: HermesConfigInput): void {
  if (input.provider.trim().length === 0 || input.model.trim().length === 0) {
    throw new ModelError('Provider dan model wajib diisi');
  }
  if (!isThinkingLevel(input.thinking)) {
    throw new ModelError(`Level thinking "${input.thinking}" tidak dikenal`);
  }

  mkdirSync(hermesHome(), { recursive: true });

  // Pertahankan kunci yang sudah ada bila pemanggil tidak mengirim kunci baru.
  // Tanpa ini, mengubah model menghapus `api_key` dari config dan provider
  // menolak semua request (HTTP 401 invalid API key).
  const keyLama = readExistingApiKey();
  const apiKey =
    input.apiKey !== undefined && input.apiKey !== null && input.apiKey.length > 0
      ? input.apiKey
      : keyLama;

  // `mcp_servers` HARUS ikut ditulis: menulis config tanpa blok ini akan
  // menghapus semua server MCP setiap kali model diganti.
  const existingServers = input.servers ?? listServers();
  const mcpBlock: Record<string, unknown> = {};
  for (const server of existingServers) {
    mcpBlock[server.name] =
      server.transport === 'http'
        ? {
            url: server.url,
            ...(server.env !== undefined ? { env: { ...server.env } } : {}),
          }
        : {
            command: server.command,
            ...(server.args !== undefined ? { args: [...server.args] } : {}),
            // `env` wajib ikut ditulis: server MCP standar sering butuh variabel
            // lingkungan (token, path) yang dideklarasikan di blok JSON.
            ...(server.env !== undefined ? { env: { ...server.env } } : {}),
          };
  }

  const config: Record<string, unknown> = {
    model: {
      default: input.model,
      provider: input.provider,
      base_url: input.baseUrl,
      // Gateway hermes mengambil key dari sini. Tanpa `api_key`, request ke
      // provider ditolak ("Invalid gateway API key") walau keychain berisi key.
      ...(apiKey !== null && apiKey.length > 0 ? { api_key: apiKey } : {}),
      max_tokens: input.maxTokens,
      api_mode: 'chat_completions',
    },
    agent: {
      max_turns: input.maxTurns ?? 150,
      reasoning_effort: input.thinking,
    },
    // KEPUTUSAN KEAMANAN: default `manual` = setiap perintah berisiko meminta
    // izin ke user. Default hermes adalah `smart` (LLM memutuskan sendiri) —
    // pada uji UX, mode itu membuat `rm -rf` berjalan TANPA dialog karena
    // penilai LLM menganggapnya aman. Pengguna bisa mengubahnya di pengaturan.
    approvals: {
      mode: input.approvalMode ?? 'manual',
    },
  };

  if (existingServers.length > 0) {
    config['mcp_servers'] = mcpBlock;
  }

  writeFileSync(hermesConfigPath(), toYaml(config as never), 'utf-8');
}

/** Baca model & thinking aktif dari config yang kita tulis sendiri. */
/** Bentuk efektif yang dibaca dari config hermes milik aplikasi. */
export interface HermesConfigState extends ActiveModel {
  readonly thinking: ThinkingLevel;
  /** `manual` | `smart` | `off` — kosong berarti default hermes. */
  readonly approvalMode: string;
}

export function readHermesConfig(): HermesConfigState | null {
  const path = hermesConfigPath();
  if (!existsSync(path)) {
    return null;
  }

  try {
    const state = parseConfig(readFileSync(path, 'utf-8'));
    if (state === null) {
      return null;
    }

    const thinking = isThinkingLevel(state.thinking) ? state.thinking : 'medium';
    return {
      provider: state.provider,
      model: state.model,
      baseUrl: state.baseUrl,
      thinking,
      approvalMode: state.approvalMode,
    };
  } catch {
    return null;
  }
}

interface ParsedConfig {
  readonly provider: string;
  readonly model: string;
  readonly baseUrl: string;
  readonly thinking: string;
  readonly approvalMode: string;
}

/**
 * Parser minimal untuk file yang selalu kita tulis sendiri.
 * Membaca blok `model:` (provider/default/base_url) dan `agent:` (reasoning_effort).
 */
function parseConfig(content: string): ParsedConfig | null {
  let section = '';
  let provider = '';
  let model = '';
  let baseUrl = '';
  let thinking = '';
  let approvalMode = '';

  for (const line of content.split('\n')) {
    if (/^\S/.test(line)) {
      section = line.trim().replace(/:$/, '');
      continue;
    }
    const match = /^\s+(\w+):\s*(.+)$/.exec(line);
    if (match === null) {
      continue;
    }
    const key = match[1] ?? '';
    const value = (match[2] ?? '').trim().replace(/^["']|["']$/g, '');

    if (section === 'model') {
      if (key === 'provider') provider = value;
      else if (key === 'default') model = value;
      else if (key === 'base_url') baseUrl = value;
    } else if (section === 'agent' && key === 'reasoning_effort') {
      thinking = value;
    } else if (section === 'approvals' && key === 'mode') {
      approvalMode = value;
    }
  }

  if (provider.length === 0 || model.length === 0) {
    return null;
  }
  return { provider, model, baseUrl, thinking, approvalMode };
}
