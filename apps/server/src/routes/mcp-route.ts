/** Route manajemen server MCP. */
import { ErrorCode } from '@sentry-bot/shared-types';
import { loadConfig } from '../store/config-store.ts';
import {
  addServer,
  isValidServerName,
  listServers,
  McpError,
  type McpTransport,
  type McpTrust,
  removeServer,
} from '../store/mcp-store.ts';
import { readHermesConfig } from '../store/model-store.ts';
import { getGateway } from '../store/runtime.ts';
import { setGatewayStatus } from './config-route.ts';
import { badRequest, fail, ok } from './respond.ts';

/** Model aktif dalam bentuk yang dibutuhkan `mcp-store`. */
function activeModel(): {
  provider: string;
  model: string;
  baseUrl: string;
  maxTokens: number;
  thinking: string;
} {
  const stored = loadConfig();
  const hermes = readHermesConfig();
  return {
    provider: hermes?.provider ?? stored.provider,
    model: hermes?.model ?? stored.model,
    baseUrl: hermes?.baseUrl ?? stored.baseUrl,
    maxTokens: stored.maxTokens,
    thinking: hermes?.thinking ?? stored.thinking,
  };
}

/**
 * Restart gateway agar perubahan server MCP dipakai agent.
 *
 * Restart bisa memakan >10 detik (menunggu port bebas + start proses baru).
 * Bila ditunggu di dalam request, `Bun.serve` memutus koneksi karena melewati
 * idle timeout 10s sehingga klien melihat "server tidak menjawab". Karena itu
 * restart dijalankan di latar dan fungsi ini hanya melaporkan bahwa proses
 * sudah dimulai.
 */
function restartGateway(): boolean {
  const gateway = getGateway();
  if (gateway === null) {
    return false;
  }
  // Server MCP dibaca hermes dari `config.yaml` saat run dimulai, jadi tidak
  // perlu restart proses gateway. `reconfigure({})` kini idempoten (tidak
  // restart bila provider & kunci sama) dan tetap dipanggil agar status
  // dilaporkan konsisten.
  void gateway
    .reconfigure({})
    .then((started) => setGatewayStatus(started ? 'ready' : 'error'))
    .catch(() => setGatewayStatus('error'));
  return true;
}

/** GET /api/mcp — daftar server. */
export function list(): Response {
  return ok({ servers: listServers() });
}

/**
 * POST /api/mcp/import — impor blok JSON gaya `mcpServers` standar.
 *
 * Format yang diterima (sama seperti dokumentasi server MCP):
 * ```json
 * { "mcpServers": { "nama": { "command": "npx", "args": [...], "env": {...} } } }
 * ```
 * Parser dijalankan di server, bukan browser, sehingga kunci `env` dan variasi
 * umum ikut didukung. Body boleh berupa objek itu sendiri atau `{ json: "<teks>" }`.
 */
export async function importJson(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest('Body harus JSON');
  }

  const teks = (body as { json?: unknown }).json;
  let root: unknown = body;
  if (typeof teks === 'string') {
    try {
      root = JSON.parse(teks);
    } catch {
      return badRequest('Teks JSON tidak valid');
    }
  }
  if (root === null || typeof root !== 'object') {
    return badRequest('JSON harus berupa objek');
  }

  const peta = (root as { mcpServers?: unknown }).mcpServers ?? (root as Record<string, unknown>);
  if (peta === null || typeof peta !== 'object') {
    return badRequest('Tidak ada "mcpServers" pada JSON');
  }

  const entri = Object.entries(peta as Record<string, unknown>).filter(
    ([, nilai]) => nilai !== null && typeof nilai === 'object',
  );
  if (entri.length === 0) {
    return badRequest('Tidak ada server pada JSON');
  }

  const belumValid = entri.find(([nama]) => !isValidServerName(nama));
  if (belumValid !== undefined) {
    return badRequest(`Nama server "${belumValid[0]}" tidak valid`);
  }

  const ditambah: string[] = [];
  for (const [nama, nilai] of entri) {
    const cfg = nilai as {
      command?: unknown;
      args?: unknown;
      url?: unknown;
      env?: unknown;
      trust?: unknown;
    };
    const url = typeof cfg.url === 'string' ? cfg.url.trim() : '';
    const command = typeof cfg.command === 'string' ? cfg.command.trim() : '';
    if (url.length === 0 && command.length === 0) {
      return badRequest(`Server "${nama}" harus punya "command" atau "url"`);
    }
    const args = Array.isArray(cfg.args) ? cfg.args.map(String) : undefined;
    const env =
      cfg.env !== null && typeof cfg.env === 'object'
        ? Object.fromEntries(
            Object.entries(cfg.env as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
          )
        : undefined;
    const trust: McpTrust = cfg.trust === 'full' ? 'full' : 'untrusted';

    addServer(
      {
        name: nama,
        transport: url.length > 0 ? 'http' : 'stdio',
        command,
        url,
        trust,
        ...(args !== undefined ? { args } : {}),
        ...(env !== undefined ? { env } : {}),
      },
      activeModel(),
    );
    ditambah.push(nama);
  }

  const restarted = restartGateway();
  return ok({ servers: listServers(), restarted, ditambah });
}

interface AddBody {
  readonly name?: unknown;
  readonly transport?: unknown;
  readonly command?: unknown;
  readonly args?: unknown;
  readonly url?: unknown;
  readonly trust?: unknown;
}

/** POST /api/mcp — tambah/ganti server. */
export async function add(request: Request): Promise<Response> {
  let body: AddBody;
  try {
    body = (await request.json()) as AddBody;
  } catch {
    return badRequest('Body harus JSON');
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const transport: McpTransport = body.transport === 'http' ? 'http' : 'stdio';
  const command = typeof body.command === 'string' ? body.command.trim() : '';
  const url = typeof body.url === 'string' ? body.url.trim() : '';
  const args = Array.isArray(body.args) ? body.args.map(String) : undefined;
  const trust: McpTrust = body.trust === 'full' ? 'full' : 'untrusted';

  if (name.length === 0) {
    return badRequest('Field "name" wajib diisi');
  }

  try {
    const servers = addServer(
      { name, transport, command, url, trust, ...(args !== undefined ? { args } : {}) },
      activeModel(),
    );
    const restarted = restartGateway();
    return ok({ servers, restarted });
  } catch (cause) {
    if (cause instanceof McpError) {
      return fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}

/** DELETE /api/mcp?name= — hapus server. */
export async function remove(url: URL): Promise<Response> {
  const name = url.searchParams.get('name');
  if (name === null || name.length === 0) {
    return badRequest('Parameter "name" wajib diisi');
  }

  try {
    const servers = removeServer(name, activeModel());
    const restarted = restartGateway();
    return ok({ servers, restarted });
  } catch (cause) {
    if (cause instanceof McpError) {
      return fail(ErrorCode.BadRequest, cause.message);
    }
    throw cause;
  }
}
