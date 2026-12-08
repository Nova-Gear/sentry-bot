/**
 * Manajemen server MCP (Model Context Protocol).
 *
 * Kontrak dari implementasi hermes:
 *  - config: `mcp_servers.<name>` di `config.yaml`
 *  - stdio : `{ command, args?, env? }`
 *  - HTTP  : `{ url, headers? }`
 *  - CLI   : `hermes mcp add|remove|test` (tanpa output JSON untuk `list`)
 *
 * Karena `list` tidak punya mode JSON, kita membaca `mcp_servers` dari config
 * yang kita tulis sendiri. Ini konsisten dengan pendekatan model/thinking.
 *
 * File yang ditulis adalah config TERISOLASI milik aplikasi, jadi konfigurasi
 * MCP global user di `~/.hermes` tidak diubah.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { hermesHome } from '../agent/gateway-process.ts';
import { readJson, writeJson } from './json-file.ts';
import { writeHermesConfig } from './model-store.ts';

export type McpTransport = 'stdio' | 'http';

/**
 * Tingkat kepercayaan server MCP.
 *
 * `untrusted` membuat SETIAP tool yang bisa menulis wajib approval sebelum
 * dijalankan (perilaku hermes: `trust: untrusted` di `mcp_servers.<name>`).
 * Default `untrusted` dipilih di aplikasi ini karena server MCP adalah kode
 * pihak ketiga yang berjalan di mesin user.
 */
export type McpTrust = 'full' | 'untrusted';

export interface McpServer {
  readonly name: string;
  readonly transport: McpTransport;
  /** Command untuk stdio. */
  readonly command?: string;
  /** Argumen untuk stdio. */
  readonly args?: readonly string[];
  /** URL untuk transport HTTP/SSE. */
  readonly url?: string;
  /** Variabel lingkungan untuk proses stdio (format MCP standar: `env`). */
  readonly env?: Readonly<Record<string, string>>;
  readonly trust: McpTrust;
}

export class McpError extends Error {}

/** Nama server hanya boleh huruf, angka, tanda hubung, dan garis bawah. */
const NAME_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export function isValidServerName(name: string): boolean {
  return NAME_PATTERN.test(name);
}

export function hermesConfigPath(): string {
  return `${hermesHome()}/config.yaml`;
}

/**
 * Baca blok `mcp_servers` dari config.yaml.
 *
 * Mendukung dua bentuk `args` yang ditulis writer kita maupun oleh hermes:
 *   - inline : `args: ["-y", "mcp-fs"]`
 *   - blok   : `args:\n  - "-y"\n  - "mcp-fs"`
 */
function readRawServers(): Record<string, Record<string, unknown>> {
  const path = hermesConfigPath();
  if (!existsSync(path)) {
    return {};
  }

  const lines = readFileSync(path, 'utf-8').split('\n');
  const result: Record<string, Record<string, unknown>> = {};

  let inMcp = false;
  let serverName: string | null = null;
  let serverIndent = 0;
  let listKey: string | null = null;

  for (const line of lines) {
    if (/^\S/.test(line)) {
      inMcp = line.trim().startsWith('mcp_servers:');
      serverName = null;
      listKey = null;
      continue;
    }
    if (!inMcp) {
      continue;
    }

    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }

    const indent = line.length - line.trimStart().length;

    // Item list (`- "-y"`) untuk kunci sebelumnya.
    if (trimmed.startsWith('- ') && serverName !== null && listKey !== null) {
      const entry = result[serverName];
      if (entry !== undefined) {
        const current = Array.isArray(entry[listKey]) ? (entry[listKey] as string[]) : [];
        current.push(
          trimmed
            .slice(2)
            .trim()
            .replace(/^["']|["']$/g, ''),
        );
        entry[listKey] = current;
      }
      continue;
    }

    const match = /^([\w.-]+):\s*(.*)$/.exec(trimmed);
    if (match === null) {
      continue;
    }
    const key = match[1] ?? '';
    const value = (match[2] ?? '').trim();

    // Level server: `  nama:`
    if (value.length === 0 && (serverName === null || indent <= serverIndent)) {
      serverName = key;
      serverIndent = indent;
      listKey = null;
      result[serverName] = {};
      continue;
    }

    const server = serverName === null ? undefined : result[serverName];
    if (server === undefined) {
      continue;
    }

    if (value.length === 0) {
      // Kunci bersarang yang isinya list (mis. `args:`).
      listKey = key;
      if (key === 'args') {
        server[key] = [];
      }
      continue;
    }

    listKey = null;
    if (key === 'command' || key === 'url' || key === 'trust') {
      server[key] = value.replace(/^["']|["']$/g, '');
    } else if (key === 'args' && value.startsWith('[')) {
      server[key] = value
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((item) => item.trim().replace(/^["']|["']$/g, ''))
        .filter((item) => item.length > 0);
    }
  }

  return result;
}

/** Bentuk kanonik server untuk UI & penyimpanan. */
function toServer(name: string, raw: Record<string, unknown>): McpServer {
  const command = typeof raw['command'] === 'string' ? raw['command'] : undefined;
  const url = typeof raw['url'] === 'string' ? raw['url'] : undefined;
  const args = Array.isArray(raw['args']) ? raw['args'].map(String) : undefined;
  // `env` dibaca balik agar tidak hilang saat config ditulis ulang.
  const envRaw = raw['env'];
  const env =
    envRaw !== null && typeof envRaw === 'object'
      ? Object.fromEntries(
          Object.entries(envRaw as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
        )
      : undefined;

  const trust: McpTrust = raw['trust'] === 'full' ? 'full' : 'untrusted';

  if (url !== undefined) {
    return { name, transport: 'http', url, trust, ...(env !== undefined ? { env } : {}) };
  }
  return {
    name,
    transport: 'stdio',
    trust,
    ...(command !== undefined ? { command } : {}),
    ...(args !== undefined ? { args } : {}),
    ...(env !== undefined ? { env } : {}),
  };
}

/** Path penyimpanan server MCP milik aplikasi (JSON, bukan YAML). */
function mcpJsonPath(): string {
  return join(hermesHome(), '..', 'mcp-servers.json');
}

/**
 * Daftar server MCP aktif.
 *
 * Sumber kebenaran adalah JSON milik aplikasi. Sebelumnya daftar dibaca dengan
 * parser YAML buatan sendiri yang tidak memahami map bersarang, sehingga
 * `env` hilang saat dibaca balik.
 *
 * SINKRONISASI: agent juga bisa menambahkan server MCP dengan menulis langsung
 * ke `config.yaml` hermes (diluar aplikasi). Server seperti itu dulu tidak
 * pernah muncul di pengaturan. Sekarang setiap pembacaan membandingkan isi
 * YAML dengan JSON dan mengimpor yang belum ada, sehingga UI selalu
 * mencerminkan apa yang benar-benar dipakai agent.
 */
export function listServers(): readonly McpServer[] {
  const path = mcpJsonPath();
  let lokal: readonly McpServer[] = [];
  if (existsSync(path)) {
    const data = readJson<{ servers?: unknown }>(path);
    if (data !== null && Array.isArray(data.servers)) {
      lokal = data.servers.filter(isStoredServer);
    }
  }

  // Ambil yang ada di config.yaml; impor yang belum dikenal JSON.
  const dariYaml = Object.entries(readRawServers()).map(([name, value]) => toServer(name, value));
  const dikenal = new Set(lokal.map((s) => s.name));
  const tambahan = dariYaml.filter((s) => !dikenal.has(s.name) && s.command !== undefined);

  if (tambahan.length > 0) {
    const gabungan = [...lokal, ...tambahan];
    writeJson(path, { servers: gabungan });
    return gabungan;
  }
  if (lokal.length > 0) {
    return lokal;
  }
  // Belum ada JSON sama sekali: inisialisasi dari YAML.
  if (dariYaml.length > 0) {
    writeJson(path, { servers: dariYaml });
  }
  return dariYaml;
}

/** Validasi bentuk server yang dibaca dari JSON. */
function isStoredServer(value: unknown): value is McpServer {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const item = value as Record<string, unknown>;
  return typeof item['name'] === 'string' && (item['transport'] === 'stdio' || item['transport'] === 'http');
}

/** Simpan daftar server ke JSON aplikasi. */
function saveServers(servers: readonly McpServer[]): void {
  writeJson(mcpJsonPath(), { servers });
}

interface MutableConfig {
  [key: string]: unknown;
}

/**
 * Tulis ulang blok `mcp_servers` tanpa menghapus bagian config lain.
 *
 * Config di file adalah YAML yang kita tulis sendiri (model + agent). Untuk
 * menambah/menghapus MCP kita baca model & agent aktif, lalu tulis ulang
 * lengkap termasuk `mcp_servers`.
 */
function persist(
  servers: readonly McpServer[],
  model: { provider: string; model: string; baseUrl: string; maxTokens: number; thinking: string },
): void {
  // SATU jalur penulisan config untuk seluruh aplikasi.
  //
  // Sebelumnya modul ini menyusun `config.yaml` sendiri dan akibatnya:
  //  - `model.api_key` HILANG setiap kali server MCP diubah → provider menolak
  //    request (HTTP 401 invalid API key);
  //  - `env` tiap server dibuang;
  //  - `agent.max_turns`/`approvals.mode` kembali ke nilai hard-code.
  // Sekarang semua nilai diserahkan ke `writeHermesConfig` yang menjaga hal-hal
  // tersebut.
  writeHermesConfig({
    provider: model.provider,
    model: model.model,
    baseUrl: model.baseUrl,
    maxTokens: model.maxTokens,
    thinking: model.thinking as never,
    apiKey: null, // null = warisi kunci yang sudah ada di config
    servers,
  });
  saveServers(servers);
}

export interface AddServerInput {
  readonly name: string;
  readonly transport: McpTransport;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly url?: string;
  /** Variabel lingkungan untuk proses stdio. */
  readonly env?: Readonly<Record<string, string>>;
  /** Default `untrusted`: tool yang menulis wajib approval. */
  readonly trust?: McpTrust;
}

/** Tambah atau ganti satu server MCP. */
export function addServer(
  input: AddServerInput,
  model: { provider: string; model: string; baseUrl: string; maxTokens: number; thinking: string },
): readonly McpServer[] {
  if (!isValidServerName(input.name)) {
    throw new McpError('Nama server hanya boleh huruf, angka, -, dan _ (maks 64)');
  }

  const trust: McpTrust = input.trust ?? 'untrusted';
  const env = input.env !== undefined ? { env: input.env } : {};
  const next: McpServer =
    input.transport === 'http'
      ? { name: input.name, transport: 'http', url: input.url ?? '', trust, ...env }
      : {
          name: input.name,
          transport: 'stdio',
          command: input.command ?? '',
          trust,
          ...(input.args !== undefined ? { args: input.args } : {}),
          ...env,
        };

  if (next.transport === 'http' && (next.url ?? '').length === 0) {
    throw new McpError('URL wajib untuk transport HTTP');
  }
  if (next.transport === 'stdio' && (next.command ?? '').length === 0) {
    throw new McpError('Command wajib untuk transport stdio');
  }
  if (next.transport === 'http' && !/^https?:\/\//.test(next.url ?? '')) {
    throw new McpError('URL harus diawali http:// atau https://');
  }

  const others = listServers().filter((server) => server.name !== input.name);
  const servers = [...others, next];
  persist(servers, model);
  return servers;
}

/** Hapus satu server MCP berdasarkan nama. */
export function removeServer(
  name: string,
  model: { provider: string; model: string; baseUrl: string; maxTokens: number; thinking: string },
): readonly McpServer[] {
  const existing = listServers();
  if (!existing.some((server) => server.name === name)) {
    throw new McpError(`Server "${name}" tidak ditemukan`);
  }
  const servers = existing.filter((server) => server.name !== name);
  persist(servers, model);
  return servers;
}
