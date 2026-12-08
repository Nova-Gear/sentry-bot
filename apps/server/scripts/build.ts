/**
 * Build backend menjadi executable mandiri per platform.
 *
 * `bun build --compile` menyertakan runtime Bun di dalam binary, sehingga user
 * tidak perlu memasang Bun.
 *
 * Pemakaian:
 *   bun run scripts/build.ts                    # host saat ini
 *   bun run scripts/build.ts --target=darwin-arm64
 *   bun run scripts/build.ts --target=windows-x64
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

type BunTarget = 'bun-darwin-arm64' | 'bun-darwin-x64' | 'bun-windows-x64' | 'bun-windows-arm64';

interface TargetSpec {
  readonly bunTarget: BunTarget;
  readonly triple: string;
  readonly outfile: string;
}

const TARGETS: Record<string, TargetSpec> = {
  'darwin-arm64': {
    bunTarget: 'bun-darwin-arm64',
    triple: 'aarch64-apple-darwin',
    outfile: 'sentry-bot',
  },
  'darwin-x64': {
    bunTarget: 'bun-darwin-x64',
    triple: 'x86_64-apple-darwin',
    outfile: 'sentry-bot',
  },
  'windows-x64': {
    bunTarget: 'bun-windows-x64',
    triple: 'x86_64-pc-windows-msvc',
    outfile: 'sentry-bot.exe',
  },
  'windows-arm64': {
    bunTarget: 'bun-windows-arm64',
    triple: 'aarch64-pc-windows-msvc',
    outfile: 'sentry-bot.exe',
  },
};

function hostTarget(): string {
  if (process.platform === 'darwin' && process.arch === 'arm64') return 'darwin-arm64';
  if (process.platform === 'darwin' && process.arch === 'x64') return 'darwin-x64';
  if (process.platform === 'win32' && process.arch === 'x64') return 'windows-x64';
  if (process.platform === 'win32' && process.arch === 'arm64') return 'windows-arm64';
  throw new Error(`Host ${process.platform}/${process.arch} tidak didukung`);
}

function parseTargetArg(): string {
  const arg = process.argv.find((item) => item.startsWith('--target='));
  return arg ? arg.slice('--target='.length) : hostTarget();
}

async function main(): Promise<void> {
  const targetName = parseTargetArg();
  const spec = TARGETS[targetName];

  if (spec === undefined) {
    throw new Error(
      `Target "${targetName}" tidak dikenal. Pilihan: ${Object.keys(TARGETS).join(', ')}`,
    );
  }

  const root = join(import.meta.dir, '..');
  const outDir = join(root, 'dist');
  const binaryDir = join(root, '..', 'desktop', 'src-tauri', 'binaries');

  mkdirSync(outDir, { recursive: true });
  mkdirSync(binaryDir, { recursive: true });

  const entry = join(root, 'src', 'index.ts');
  const localOut = join(outDir, spec.outfile);
  const isWindowsOutput = spec.outfile.endsWith('.exe');
  const sidecarName = `sentry-bot-server-${spec.triple}${isWindowsOutput ? '.exe' : ''}`;
  const sidecarOut = join(binaryDir, sidecarName);

  console.log(`[build] ${targetName} → ${localOut}`);

  const build = Bun.spawnSync([
    'bun',
    'build',
    entry,
    '--compile',
    `--target=${spec.bunTarget}`,
    '--minify',
    `--outfile=${localOut}`,
  ]);
  if (build.exitCode !== 0) {
    throw new Error(`bun build gagal: ${build.stderr.toString()}`);
  }

  const copy = Bun.spawnSync(['cp', localOut, sidecarOut]);
  if (copy.exitCode !== 0) {
    throw new Error(`Gagal menyalin sidecar: ${copy.stderr.toString()}`);
  }

  console.log(`[build] sidecar siap → ${sidecarOut}`);
}

await main();
