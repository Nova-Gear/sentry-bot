/**
 * Menjalankan `hermes gateway run` sebagai proses anak.
 *
 * Kontrak dari implementasi hermes (`gateway/config.py`):
 *   API_SERVER_ENABLED=true, API_SERVER_HOST, API_SERVER_PORT, API_SERVER_KEY
 * mengaktifkan platform `api_server` (OpenAI-compatible HTTP server).
 *
 * `HERMES_HOME` diarahkan ke folder data aplikasi supaya sessions/logs milik
 * Sentry Bot terpisah dari konfigurasi global user.
 */
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import type { GatewayStatus } from '@sentry-bot/shared-types';

import { dataDir, pathWithDirectory } from '../platform.ts';

export interface GatewayOptions {
  readonly port: number;
  readonly apiKey: string;
  readonly hermesBinary: string;
  readonly logFile: string;
  readonly provider: string;
  readonly providerApiKey: string | null;
}

export function gatewayBaseUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/** Home hermes milik aplikasi (overridable lewat env). */
export function hermesHome(): string {
  return process.env['SENTRY_BOT_HERMES_HOME'] ?? join(dataDir(), '.hermes');
}

export class GatewayProcess {
  private child: ChildProcess | null = null;
  private state: GatewayStatus = 'stopped';
  private lastError: string | null = null;
  private current: GatewayOptions;

  constructor(options: GatewayOptions) {
    this.current = options;
  }

  /** Opsi gateway yang sedang berlaku (diperbarui lewat `reconfigure`). */
  get options(): GatewayOptions {
    return this.current;
  }

  /**
   * Ganti provider/key lalu jalankan ulang gateway.
   * Dipakai saat user memilih model dari provider lain.
   *
   * Penting: `stop()` mengirim SIGTERM secara asinkron. Gateway lama masih
   * memegang port saat proses baru start → proses baru crash (exit 1,
   * "address already in use"). Karena itu kita tunggu port benar-benar bebas
   * sebelum spawn ulang.
   */
  async reconfigure(
    patch: Partial<Pick<GatewayOptions, 'provider' | 'providerApiKey'>>,
  ): Promise<boolean> {
    const merged: GatewayOptions = { ...this.current, ...patch };

    // Idempoten: bila provider & kunci tidak berubah dan gateway masih sehat,
    // jangan restart. Restart berulang membuat hermes menerima banyak SIGTERM,
    // menganggapnya restart-loop, lalu menolak start ("berhenti kode 0/1") —
    // gejala yang muncul setiap kali pengaturan disimpan.
    const sama =
      merged.provider === this.current.provider &&
      merged.providerApiKey === this.current.providerApiKey;
    if (sama && (await this.waitForHealth(1_500))) {
      this.current = merged;
      this.state = 'ready';
      this.lastError = null;
      return true;
    }

    this.current = merged;
    this.stop();
    await this.waitForPortFree(this.options.port, 20_000);
    return this.start();
  }

  /** Tunggu sampai tidak ada proses yang listen di port tertentu. */
  private async waitForPortFree(port: number, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const busy = await this.isPortBusy(port);
      if (!busy) {
        return;
      }
      await Bun.sleep(250);
    }
  }

  /** Cek apakah port sedang dipakai (ubah dari health check, bukan fetch). */
  private async isPortBusy(port: number): Promise<boolean> {
    try {
      const socket = await Bun.connect({
        hostname: '127.0.0.1',
        port,
        socket: { data: () => {}, open: () => {}, close: () => {}, error: () => {} },
      });
      socket.end();
      return true;
    } catch {
      return false;
    }
  }

  get status(): GatewayStatus {
    return this.state;
  }

  /**
   * Samakan status internal dengan status yang dilaporkan aplikasi.
   * Dipakai `setGatewayStatus` agar UI dan pemeriksaan chat tidak pernah
   * berbeda pendapat: UI hijau tetapi chat menolak (atau sebaliknya).
   */
  syncStatus(status: GatewayStatus): void {
    if (this.state === status) {
      return;
    }
    this.state = status;
    if (status === 'ready') {
      this.lastError = null;
    }
  }

  get error(): string | null {
    return this.lastError;
  }

  authHeaders(): Record<string, string> {
    return this.options.apiKey.length > 0 ? { Authorization: `Bearer ${this.options.apiKey}` } : {};
  }

  /**
   * Apakah gateway yang sedang berjalan memakai API key yang sama dengan kita.
   * Dicek dengan memanggil endpoint yang butuh auth: 401 = key berbeda.
   */
  private async keyMatches(): Promise<boolean> {
    try {
      const response = await fetch(`${gatewayBaseUrl(this.options.port)}/v1/models`, {
        headers: this.authHeaders(),
        signal: AbortSignal.timeout(2_000),
      });
      return response.status !== 401 && response.status !== 403;
    } catch {
      return false;
    }
  }

  /**
   * Hentikan gateway milik HERMES_HOME aplikasi ini agar bisa start ulang dengan
   * key yang benar. Memakai `hermes gateway stop` supaya hermes membersihkan
   * state-nya sendiri (PID, socket, lock) — bukan kill paksa.
   */
  private async stopExistingGateway(): Promise<void> {
    try {
      Bun.spawnSync([this.options.hermesBinary, 'gateway', 'stop', '--accept-hooks'], {
        env: { ...process.env, HERMES_HOME: hermesHome() },
        stdout: 'ignore',
        stderr: 'ignore',
        timeout: 20_000,
      });
    } catch {
      // bila perintah stop tidak tersedia, lanjut saja: start() akan menunggu
      // port bebas dan melaporkan error yang jelas.
    }
    await this.waitForPortFree(this.options.port, 20_000);
  }

  /**
   * Env var API key provider yang dibaca hermes.
   * Hermes memetakan `deepseek` → `DEEPSEEK_API_KEY`, dan seterusnya.
   */
  private providerEnv(): Record<string, string> {
    const provider = this.options.provider.toUpperCase();
    const key = this.options.providerApiKey;
    if (key === null || key.length === 0) {
      return {};
    }
    return { [`${provider}_API_KEY`]: key, HERMES_API_KEY: key };
  }

  /** Mulai gateway lalu tunggu `/health` merespons. */
  /**
   * Hapus `gateway_state.json` yang basi.
   *
   * Hermes v0.23.6 menolak start bila state menunjuk gateway lain yang sudah
   * mati ("The host gateway already serves profile ..."). File ini hanya cache
   * status, jadi aman dihapus bila PID di dalamnya tidak hidup.
   */
  private clearStaleState(): void {
    const statePath = join(hermesHome(), 'gateway_state.json');
    if (!existsSync(statePath)) {
      return;
    }
    try {
      const parsed = JSON.parse(readFileSync(statePath, 'utf-8')) as { pid?: unknown };
      const pid = typeof parsed.pid === 'number' ? parsed.pid : null;
      const alive =
        pid !== null ? Bun.spawnSync(['kill', '-0', String(pid)]).exitCode === 0 : false;
      if (!alive) {
        rmSync(statePath, { force: true });
        console.log('[sentry-bot] state gateway basi dibersihkan');
      }
    } catch {
      // File rusak juga tidak berguna: buang.
      rmSync(statePath, { force: true });
    }
  }

  /**
   * Hapus penanda restart-loop hermes.
   *
   * Hermes mematikan gateway bila mendeteksi >=3 boot beruntun tanpa jeda
   * (mis. karena aplikasi melakukan beberapa restart saat mengubah setting).
   * Penanda itu artefak dari restart kita sendiri, bukan loop tak terkendali,
   * sehingga dibersihkan agar gateway bisa hidup lagi.
   */
  private clearRestartLoopBreaker(): void {
    try {
      rmSync(join(hermesHome(), 'gateway', 'restart_loop.json'), { force: true });
    } catch {
      // tidak ada penanda / tidak bisa dihapus: biarkan hermes yang memutuskan
    }
  }

  async start(timeoutMs = 90_000): Promise<boolean> {
    if (this.state === 'ready') {
      return true;
    }
    this.state = 'starting';
    this.lastError = null;

    this.clearStaleState();
    this.clearRestartLoopBreaker();

    // Hermes hanya mengizinkan SATU gateway per host ("one gateway per host
    // serves every profile"). Bila gateway sudah berjalan di port ini, jangan
    // spawn proses kedua (proses baru langsung keluar kode 0 sehingga aplikasi
    // salah menyimpulkan "gagal start").
    //
    // Namun gateway lama mungkin dijalankan dengan API key berbeda, sehingga
    // request ke endpoint chat ditolak ("Invalid gateway API key"). Karena itu
    // gateway lama hanya dipakai ulang bila key-nya cocok; bila tidak, gateway
    // yang memakai HERMES_HOME aplikasi ini dihentikan agar bisa start ulang
    // dengan key yang benar.
    if (await this.waitForHealth(1_500)) {
      if (await this.keyMatches()) {
        this.state = 'ready';
        console.log('[sentry-bot] memakai gateway hermes yang sudah berjalan');
        return true;
      }
      console.log('[sentry-bot] gateway lama memakai key lain: dihentikan untuk start ulang');
      await this.stopExistingGateway();
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HERMES_HOME: hermesHome(),
      API_SERVER_ENABLED: 'true',
      API_SERVER_HOST: '127.0.0.1',
      API_SERVER_PORT: String(this.options.port),
      API_SERVER_KEY: this.options.apiKey,
      PATH: pathWithDirectory(join(this.options.hermesBinary, '..')),
      ...this.providerEnv(),
    };

    const anak = spawn(this.options.hermesBinary, ['gateway', 'run', '--accept-hooks'], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
    this.child = anak;

    anak.on('exit', (code) => {
      // Abaikan proses lama: saat reconfigure, gateway sebelumnya dihentikan dan
      // event `exit`-nya bisa datang SETELAH gateway baru siap.
      if (this.child !== anak) {
        return;
      }
      // Hermes hanya mengizinkan satu gateway per host. Bila proses kita keluar
      // tetapi port itu tetap sehat, berarti gateway lain (milik HERMES_HOME yang
      // sama) yang melayani: itu keadaan sah, bukan kegagalan. Start() di bawah
      // akan memastikan lewat health check.
      void this.waitForHealth(3_000).then((sehat) => {
        if (this.child !== anak) {
          return;
        }
        if (sehat) {
          this.state = 'ready';
          this.lastError = null;
          return;
        }
        if (this.state !== 'stopped') {
          this.state = 'error';
          this.lastError = `hermes gateway berhenti (kode ${code ?? 'null'})`;
        }
      });
    });

    const ready = await this.waitForHealth(timeoutMs);
    this.state = ready ? 'ready' : 'error';
    if (ready) {
      // Error dari percobaan/proses sebelumnya tidak boleh tertinggal: status
      // `ready` dengan `error` terisi membuat chat menolak walau gateway hidup.
      this.lastError = null;
    } else {
      this.lastError =
        this.lastError ?? `gateway tidak siap dalam ${Math.round(timeoutMs / 1000)} detik`;
    }
    return ready;
  }

  private async waitForHealth(timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    const url = `${gatewayBaseUrl(this.options.port)}/health`;

    while (Date.now() < deadline) {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(2_000),
          headers: this.authHeaders(),
        });
        if (response.ok) {
          return true;
        }
      } catch {
        // belum listen — polling lagi
      }
      await Bun.sleep(500);
    }
    return false;
  }

  /** Hentikan gateway beserta proses anaknya. */
  stop(): void {
    this.state = 'stopped';
    const child = this.child;
    this.child = null;
    if (child !== null && child.pid !== undefined) {
      try {
        if (process.platform === 'win32') {
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
        } else {
          process.kill(-child.pid, 'SIGTERM');
        }
      } catch {
        child.kill();
      }
    }

    // Jaring pengaman: hermes v0.23.x menjalankan gateway sebagai proses
    // python lepas (bukan `hermes gateway`), kadang yatim (PPID=1). Proses
    // seperti itu tidak ikut SIGTERM grup, dan akan menahan port sehingga
    // gateway berikutnya gagal. Bersihkan berdasarkan port.
    if (process.platform !== 'win32') {
      this.killPortOwner(this.options.port);
    }
  }

  /**
   * Hentikan proses yang listen di port gateway.
   *
   * Hanya dipakai untuk port gateway sendiri (bukan port aplikasi), sehingga
   * tidak mungkin menyentuh proses lain di luar wewenang aplikasi ini.
   */
  private killPortOwner(port: number): void {
    const lsof = Bun.spawnSync(['lsof', '-nP', '-ti', `TCP:${port}`, '-sTCP:LISTEN']);
    if (lsof.exitCode !== 0) {
      return;
    }
    const pids = lsof.stdout
      .toString()
      .split('\n')
      .map((line) => Number.parseInt(line.trim(), 10))
      .filter((pid) => Number.isFinite(pid) && pid > 0 && pid !== process.pid);

    for (const pid of pids) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // proses sudah berhenti
      }
    }
  }
}
