/**
 * Instalasi engine hermes dari dalam aplikasi.
 *
 * Kenapa memakai installer resmi, bukan `pip install`:
 *  - upstream (Nous Research) menyatakan pip/brew **tidak didukung**
 *  - installer punya protokol stage resmi yang stabil:
 *      `--manifest`            → daftar stage (JSON)
 *      `--stage NAME --json`   → jalankan satu stage, hasil JSON
 *
 * PENTING — isolasi instalasi:
 * Installer resmi default-nya menulis ke `~/.hermes` dan `~/.local/bin`,
 * artinya ia bisa MENGUBAH/MEMUTAKHIRKAN hermes milik user. Karena itu Sentry
 * Bot selalu mengarahkan `HERMES_HOME`, `HERMES_INSTALL_DIR`, dan `HOME` ke
 * folder data aplikasi. Instalasi milik user tidak pernah disentuh.
 *
 * Keamanan: script diunduh lewat HTTPS setiap kali, dan hanya dijalankan
 * dengan argumen stage yang berasal dari manifest resmi itu sendiri.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { dataDir, isWindows } from '../platform.ts';

export const INSTALL_URL = 'https://hermes-agent.nousresearch.com/install.sh';
export const INSTALL_URL_WINDOWS = 'https://hermes-agent.nousresearch.com/install.ps1';

/** Folder instalasi terisolasi milik Sentry Bot. */
export function installDir(): string {
  return join(dataDir(), 'hermes');
}

/** Home hermes terisolasi (juga dipakai gateway saat runtime). */
export function isolatedHome(): string {
  return join(dataDir(), '.hermes');
}

export type InstallStatus = 'idle' | 'running' | 'done' | 'error';

export interface InstallStage {
  readonly name: string;
  readonly title: string;
  readonly needsUserInput: boolean;
}

export interface InstallState {
  readonly status: InstallStatus;
  readonly stage: string | null;
  readonly stageIndex: number;
  readonly stageTotal: number;
  readonly message: string | null;
  readonly failedStage: string | null;
}

interface StageResult {
  readonly ok?: boolean;
  readonly stage?: string;
  readonly skipped?: boolean;
  readonly error?: string;
}

let state: InstallState = {
  status: 'idle',
  stage: null,
  stageIndex: 0,
  stageTotal: 0,
  message: null,
  failedStage: null,
};

let cancelled = false;
let runningScript: string | null = null;

export function installState(): InstallState {
  return { ...state };
}

function set(patch: Partial<InstallState>): void {
  state = { ...state, ...patch };
}

function tmpDir(): string {
  return process.env['TMPDIR'] ?? '/tmp';
}

/** Unduh installer ke folder sementara aplikasi. */
async function downloadInstaller(): Promise<string> {
  const url = isWindows ? INSTALL_URL_WINDOWS : INSTALL_URL;
  const path = isWindows
    ? `${tmpDir()}/sentry-hermes-install.ps1`
    : `${tmpDir()}/sentry-hermes-install.sh`;

  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) {
    throw new Error(`Gagal mengunduh installer (${response.status})`);
  }
  await Bun.write(path, await response.text());
  return path;
}

/** Environment terisolasi: installer tidak boleh menyentuh milik user. */
function isolatedEnv(): Record<string, string> {
  const dir = installDir();
  const home = isolatedHome();
  mkdirSync(dir, { recursive: true });
  mkdirSync(home, { recursive: true });
  return {
    HERMES_HOME: home,
    HERMES_INSTALL_DIR: dir,
    HERMES_NON_INTERACTIVE: '1',
    // `HOME` ikut diisolasi agar installer tidak menulis ke ~/.local/bin user.
    HOME: home,
  };
}

function runnerArgs(scriptPath: string, extra: readonly string[]): string[] {
  return isWindows
    ? ['powershell', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...extra]
    : ['bash', scriptPath, ...extra];
}

/** Ambil daftar stage dari manifest resmi installer. */
export async function fetchStages(): Promise<readonly InstallStage[]> {
  const scriptPath = await downloadInstaller();
  const proc = Bun.spawn(runnerArgs(scriptPath, ['--manifest']), {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, ...isolatedEnv() },
  });
  const text = await new Response(proc.stdout).text();
  await proc.exited;

  try {
    const parsed = JSON.parse(text) as { stages?: unknown };
    if (!Array.isArray(parsed.stages)) {
      return [];
    }
    return parsed.stages
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map((item) => ({
        name: String(item['name'] ?? ''),
        title: String(item['title'] ?? item['name'] ?? ''),
        needsUserInput: item['needs_user_input'] === true,
      }))
      .filter((item) => item.name.length > 0);
  } catch {
    return [];
  }
}

/** Jalankan satu stage; hasil diparse dari JSON (`--json`). */
async function runStage(
  scriptPath: string,
  stage: string,
  timeoutMs: number,
): Promise<StageResult> {
  runningScript = scriptPath;
  const proc = Bun.spawn(
    runnerArgs(scriptPath, ['--stage', stage, '--json', '--non-interactive']),
    {
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env, ...isolatedEnv() },
    },
  );
  runningScript = null;

  if (cancelled) {
    try {
      proc.kill();
    } catch {
      // proses mungkin sudah selesai
    }
  }

  const timer = setTimeout(() => {
    try {
      proc.kill();
    } catch {
      // abaikan
    }
  }, timeoutMs);

  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const exitCode = await proc.exited;
  clearTimeout(timer);

  // Installer mencetak JSON di baris terakhir stdout; log lain bisa ikut.
  const jsonLine = stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{'))
    .pop();

  if (jsonLine !== undefined) {
    try {
      return JSON.parse(jsonLine) as StageResult;
    } catch {
      // jatuh ke kesimpulan dari exit code
    }
  }

  if (exitCode !== 0) {
    return {
      ok: false,
      error: (stderr.trim() || stdout.trim()).slice(0, 300) || `kode ${exitCode}`,
    };
  }
  return { ok: true };
}

/**
 * Jalankan instalasi stage demi stage.
 *
 * Stage yang butuh input user dilewati (`--non-interactive`), karena API key
 * dan gateway dikelola aplikasi ini, bukan installer.
 */
export async function startInstall(): Promise<void> {
  if (state.status === 'running') {
    return;
  }

  cancelled = false;
  set({
    status: 'running',
    stage: null,
    stageIndex: 0,
    stageTotal: 0,
    message: 'menyiapkan installer…',
    failedStage: null,
  });

  try {
    const stages = await fetchStages();
    if (stages.length === 0) {
      set({ status: 'error', message: 'manifest installer tidak terbaca' });
      return;
    }
    set({ stageTotal: stages.length });

    const scriptPath = await downloadInstaller();

    for (const [index, stage] of stages.entries()) {
      if (cancelled) {
        set({ status: 'error', message: 'instalasi dibatalkan', stage: null });
        return;
      }

      set({ stage: stage.name, stageIndex: index, message: stage.title });

      // Beri batas waktu per stage; unduhan dependensi bisa lama.
      const result = await runStage(scriptPath, stage.name, 30 * 60_000);

      if (cancelled) {
        set({ status: 'error', message: 'instalasi dibatalkan', stage: null });
        return;
      }

      if (result.ok === false) {
        // Stage yang butuh input dilewati wajar bila non-interaktif; sisanya
        // dianggap gagal nyata.
        if (stage.needsUserInput) {
          continue;
        }
        set({
          status: 'error',
          failedStage: stage.name,
          message: `stage "${stage.name}" gagal: ${result.error ?? 'tanpa pesan'}`,
        });
        return;
      }
    }

    set({
      status: 'done',
      stage: null,
      stageIndex: state.stageTotal,
      message: 'hermes terpasang',
    });
  } catch (cause) {
    set({
      status: 'error',
      message: cause instanceof Error ? cause.message : 'instalasi gagal',
    });
  }
}

/** Batalkan instalasi yang sedang berjalan. */
export function cancelInstall(): void {
  cancelled = true;
  set({ status: 'error', message: 'instalasi dibatalkan', stage: null });
  const script = runningScript;
  if (script !== null) {
    try {
      // Hentikan proses installer yang sedang aktif.
      Bun.spawnSync(['pkill', '-f', script]);
    } catch {
      // abaikan
    }
  }
}
