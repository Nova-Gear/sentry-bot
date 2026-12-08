/**
 * Entry point backend Sentry Bot.
 *
 * Server ini hanya listen di loopback: window Tauri memuat UI dari sini,
 * tidak ada akses dari luar mesin.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GatewayProcess } from './agent/gateway-process.ts';
import { detectEngine, findHermesBinary } from './agent/hermes-engine.ts';
import { dataDir, describePlatform, logDir } from './platform.ts';
import { setGatewayStatus } from './routes/config-route.ts';
import { handlePreflight, withCors } from './routes/cors.ts';
import { handleHttp } from './routes/router.ts';
import { loadConfig } from './store/config-store.ts';
import { resolveApiKey } from './store/credentials.ts';
import { ensureDir } from './store/json-file.ts';
import { writeHermesConfig } from './store/model-store.ts';
import { setGateway } from './store/runtime.ts';
import { configureRuntime } from './ws/chat-dispatcher.ts';
import { onClose, onMessage, onOpen } from './ws/chat-socket.ts';
import { onTerminalClose, onTerminalMessage, onTerminalOpen } from './ws/terminal-handler.ts';

const DEFAULT_PORT = 7_683;
const HERMES_PORT = Number.parseInt(process.env['SENTRY_BOT_HERMES_PORT'] ?? '8642', 10);

function resolvePort(): number {
  const fromEnv = Number.parseInt(process.env['SENTRY_BOT_PORT'] ?? '', 10);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_PORT;
}

type SocketTag = 'chat' | 'terminal';

const CHAT: SocketTag = 'chat';
const TERMINAL: SocketTag = 'terminal';

function startServer(host: string, port: number): Bun.Server<SocketTag> {
  try {
    return Bun.serve<SocketTag, never>({
      hostname: host,
      port,
      fetch(request, bunServer) {
        const url = new URL(request.url);
        const origin = request.headers.get('origin');

        if (request.method === 'OPTIONS') {
          return handlePreflight(origin);
        }

        if (url.pathname === '/ws' || url.pathname === '/ws/terminal') {
          const tag = url.pathname === '/ws/terminal' ? TERMINAL : CHAT;
          const upgraded = bunServer.upgrade(request, { data: tag });
          if (!upgraded) {
            return new Response('WebSocket upgrade gagal', { status: 400 });
          }
          return undefined;
        }

        return handleHttp(request).then((response) => withCors(response, origin));
      },
      websocket: {
        open(socket) {
          // Bun tidak membedakan soket per path di callback, jadi tag dari
          // upgrade dipakai untuk memilih handler.
          if (socket.data === TERMINAL) {
            onTerminalOpen(socket);
            return;
          }
          onOpen(socket);
        },
        close(socket) {
          if (socket.data === TERMINAL) {
            onTerminalClose(socket);
            return;
          }
          onClose(socket);
        },
        message(socket, message) {
          if (socket.data === TERMINAL) {
            onTerminalMessage(socket, message);
            return;
          }
          onMessage(socket, message);
        },
      },
      error(error) {
        console.error('[sentry-bot] server error:', error);
        return Response.json(
          { ok: false, error: 'Internal error', code: 'INTERNAL' },
          { status: 500 },
        );
      },
    });
  } catch (cause) {
    if ((cause as { code?: string }).code === 'EADDRINUSE') {
      throw new Error(
        `Port ${port} sudah dipakai proses lain. Tutup aplikasi Sentry Bot lain atau set SENTRY_BOT_PORT.`,
      );
    }
    throw cause;
  }
}

const host = process.env['SENTRY_BOT_HOST'] ?? '127.0.0.1';
const port = resolvePort();

ensureDir(logDir());

const hermesBinary = findHermesBinary();
const engine = await detectEngine();
const appConfig = loadConfig();
/**
 * Key gateway harus STABIL antar-restart.
 *
 * Sebelumnya dibuat acak setiap start, sehingga gateway yang masih berjalan
 * (dipakai ulang) memakai key lama dan semua request ditolak dengan
 * "Invalid gateway API key (API_SERVER_KEY)". Sekarang key disimpan di folder
 * data dan dipakai ulang.
 */
function resolveGatewayKey(): string {
  const path = join(dataDir(), 'gateway-key');
  try {
    if (existsSync(path)) {
      const isi = readFileSync(path, 'utf-8').trim();
      if (isi.length >= 32) {
        return isi;
      }
    }
  } catch {
    // file rusak: buat ulang
  }
  const baru = randomBytes(24).toString('hex');
  try {
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(path, `${baru}\n`, { mode: 0o600 });
  } catch {
    // gagal menyimpan: tetap pakai nilai sesi ini
  }
  return baru;
}

const gatewayKey = resolveGatewayKey();
const providerApiKey = await resolveApiKey(appConfig.provider);

const gateway = new GatewayProcess({
  port: HERMES_PORT,
  apiKey: gatewayKey,
  hermesBinary: hermesBinary ?? 'hermes',
  logFile: `${logDir()}/gateway.log`,
  provider: appConfig.provider,
  providerApiKey,
});

configureRuntime({ gateway });
setGateway(gateway);

const server = startServer(host, port);

console.log(`READY http://${host}:${server.port}`);
console.log(
  `[sentry-bot] ${describePlatform()} • engine hermes: ${engine.status}${
    engine.version ? ` ${engine.version}` : ''
  }`,
);

if (hermesBinary !== null) {
  // Tulis config hermes dari pilihan model aplikasi. Hermes membaca model dari
  // config ini saat start, bukan dari field `model` di body request.
  writeHermesConfig({
    provider: appConfig.provider,
    model: appConfig.model,
    baseUrl: appConfig.baseUrl,
    maxTokens: appConfig.maxTokens,
    thinking: appConfig.thinking,
    apiKey: providerApiKey,
  });
  const started = await gateway.start();
  setGatewayStatus(started ? 'ready' : 'error');
  console.log(
    started
      ? `[sentry-bot] gateway siap di :${HERMES_PORT}`
      : `[sentry-bot] gateway gagal start: ${gateway.error ?? 'unknown'}`,
  );
} else if (engine.message !== null) {
  console.warn(`[sentry-bot] ${engine.message}`);
}

function shutdown(): void {
  gateway.stop();
  server.stop(true);
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

/**
 * Pengaman proses yatim.
 *
 * Saat aplikasi Tauri ditutup paksa atau crash, shell dapat mati lebih dulu
 * sehingga backend tertinggal dan menahan port. `process.ppid` di Bun TIDAK
 * ikut diperbarui saat induk mati (terbukti saat uji), jadi pengecekan
 * dilakukan dengan `kill -0` ke PID induk asli.
 *
 * `SENTRY_BOT_NO_PARENT_WATCH=1` mematikannya untuk pemakaian sebagai server
 * mandiri.
 */
function watchParent(): void {
  if (process.env['SENTRY_BOT_NO_PARENT_WATCH'] === '1' || process.platform === 'win32') {
    return;
  }

  const originalParent = process.ppid;
  if (originalParent <= 1) {
    return;
  }

  const timer = setInterval(() => {
    const alive = Bun.spawnSync(['kill', '-0', String(originalParent)]).exitCode === 0;
    if (!alive) {
      console.log('[sentry-bot] induk berhenti — backend ikut tutup');
      shutdown();
    }
  }, 1_500);
  timer.unref();
}

watchParent();
