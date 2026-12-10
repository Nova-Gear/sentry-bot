/**
 * Runner agent lewat CLI `hermes chat`.
 *
 * Kenapa tidak memakai `/v1/runs` saja: endpoint itu TIDAK memiliki parameter
 * folder — `cwd`, `working_directory`, `in`, `directory`, `workspace`, `root`
 * semuanya diabaikan (diuji), sehingga tool agent selalu berjalan di folder home
 * dan chat dengan folder proyek tetap menulis ke `~/…`.
 *
 * CLI punya `--in DIR`, yang benar-benar mengubah folder kerja agent. Dipakai
 * untuk sesi yang punya folder; `/v1/runs` tetap menjadi jalur untuk sesi tanpa
 * folder (perilaku lama) dan cadangan bila CLI tidak tersedia.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { hermesHome } from './gateway-process.ts';
import { resolveApiKey } from '../store/credentials.ts';

export interface CliRunOptions {
  /** Folder kerja sesi. */
  readonly workdir: string;
  /** Prompt user untuk turn ini. */
  readonly text: string;
  /** System prompt tambahan (persona, aturan folder, mode). */
  readonly instructions: string | null;
  /** Id sesi hermes sebelumnya untuk melanjutkan konteks. */
  readonly resumeId: string | null;
  readonly provider: string;
  readonly model: string;
  readonly maxTurns: number;
  readonly yolo: boolean;
  /** Toolset yang DILARANG (dari permissions agent kustom). */
  readonly dilarangToolsets?: readonly string[];
  /** Path gambar lokal yang dilampirkan ke pertanyaan ini (`--image`). */
  readonly gambar?: readonly string[];
  readonly signal?: AbortSignal;
  /** Dipanggil untuk setiap potongan teks jawaban. */
  readonly onDelta: (delta: string) => void;
  /** Dipanggil saat tool mulai/selesai (untuk panel aktivitas). */
  readonly onTool?: (event: {
    readonly id: string;
    readonly name: string;
    readonly args: string;
    readonly output: string | null;
    readonly selesai: boolean;
  }) => void;
}

/** Satu item todo dari tool `todo_list`. */
export interface TodoItem {
  readonly id: string;
  readonly content: string;
  readonly status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  readonly parent?: string;
}

export interface CliRunResult {
  readonly text: string;
  /** Id sesi hermes (untuk `--resume` berikutnya). */
  readonly sessionId: string | null;
  /** Pemakaian token turn ini (dari event `result`). */
  readonly tokens: { input: number; output: number; total: number } | null;
  /** Daftar todo terakhir dari tool `todo_list` (bila agent memakainya). */
  readonly todos: readonly TodoItem[] | null;
  /** Proses berpikir model (kosong bila mesin tidak mengirimkannya). */
  readonly reasoning: string | null;
}

/** Cari binary hermes: env, lalu path yang terdeteksi engine. */
function hermesBin(): string | null {
  const dariEnv = process.env['SENTRY_BOT_HERMES_BIN'];
  if (dariEnv !== undefined && existsSync(dariEnv)) {
    return dariEnv;
  }
  const kandidat = [
    join(process.env['HOME'] ?? '', '.local', 'bin', 'hermes'),
    '/usr/local/bin/hermes',
    '/opt/homebrew/bin/hermes',
  ];
  for (const path of kandidat) {
    if (existsSync(path)) {
      return path;
    }
  }
  return null;
}

/**
 * Jalankan satu turn lewat CLI dengan folder kerja yang benar.
 *
 * Catatan: `--format stream-json` mengeluarkan JSON per baris sehingga progres
 * bisa diteruskan ke UI seperti streaming biasa.
 */
export async function runViaCli(options: CliRunOptions): Promise<CliRunResult> {
  const bin = hermesBin();
  if (bin === null) {
    throw new Error('hermes tidak ditemukan untuk dijalankan');
  }
  const apiKey = await resolveApiKey(options.provider);
  if (apiKey === null) {
    throw new Error('API key provider belum diisi');
  }

  // Instruksi digabung ke prompt: CLI tidak menerima system prompt terpisah
  // lewat argumen, jadi ditempel sebagai konteks eksplisit di awal.
  const prompt =
    options.instructions === null
      ? options.text
      : `${options.instructions}\n\n--- permintaan user ---\n${options.text}`;

  // Saat MELANJUTKAN sesi (`--resume`), hermes menolak `--in`, `--provider`, dan
  // `--max-turns` bila berbeda dari sesi asal ("creation overrides are unsupported
  // on resume"). Jadi flag itu hanya dikirim untuk turn PERTAMA.
  const lanjut = options.resumeId !== null;
  const args = ['chat', '--oneshot', '--format', 'stream-json', '-q', prompt];
  if (lanjut) {
    args.push('--resume', options.resumeId as string);
  } else {
    args.push('--in', options.workdir, '--provider', options.provider, '--max-turns', String(options.maxTurns));
    // `oneshot`: label yang memang dipakai untuk pemanggilan programmatic.
    // Hermes menolak label lain di luar SURFACES (cli/tui/gui/acp/tool/oneshot),
    // dan bila ditolak sesi tidak pernah dibuat sehingga `session_id` kosong.
    args.push('--source', 'oneshot');
    // `-t` di hermes = daftar toolset yang DIIZINKAN. HANYA dikirim saat membuat
    // sesi: pada `--resume` hermes menolak flag pembuatan ("creation overrides
    // are unsupported on resume"), sehingga turn berikutnya gagal sebelum prompt
    // diproses (gejala: model menerima "undefined").
    const semuaToolset = ['file', 'terminal', 'web', 'skills', 'browser', 'todo'];
    const diizinkan = semuaToolset.filter(
      (t) => !(options.dilarangToolsets ?? []).includes(t),
    );
    args.push('-t', diizinkan.join(','));
  }
  if (options.yolo) {
    args.push('--yolo');
  }
  // Lampiran gambar: CLI hermes menerima `--image PATH` per pertanyaan. Format
  // lain (dokumen) tidak didukung CLI; isinya disebut di prompt oleh pemanggil.
  for (const gambar of options.gambar ?? []) {
    args.push('--image', gambar);
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HERMES_HOME: hermesHome(),
    [`${options.provider.toUpperCase()}_API_KEY`]: apiKey,
    HERMES_API_KEY: apiKey,
  };

  let sessionId: string | null = null;
  let teks = '';
  let token: { input: number; output: number; total: number } | null = null;
  let todos: readonly TodoItem[] | null = null;
  /**
   * Teks FINAL dari event `result`. Dipakai menggantikan akumulasi delta, karena
   * CLI mengirim teks yang sama lewat delta sekaligus result sehingga laporan
   * bisa tampil dua kali.
   */
  let teksFinal: string | null = null;
  /** Proses berpikir, bila mesin mengirimkannya (saat ini tidak). */
  let reasoning = '';
  // id alat -> {name, args} untuk menggabungkan tool_use dengan tool_result.
  const alatBerjalan = new Map<string, { name: string; args: string }>();
  let stderr = '';

  await new Promise<void>((resolve, reject) => {
    const child = spawn(bin, args, { env, cwd: options.workdir, windowsHide: true });

    const bunuh = (): void => {
      try {
        child.kill('SIGTERM');
      } catch {
        // proses sudah berhenti
      }
    };
    options.signal?.addEventListener('abort', bunuh, { once: true });

    let buffer = '';
    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf-8');
      const baris = buffer.split('\n');
      buffer = baris.pop() ?? '';
      for (const line of baris) {
        const trimmed = line.trim();
        if (trimmed.length === 0) continue;
        try {
          const evt = JSON.parse(trimmed) as {
            type?: string;
            text?: string;
            delta?: string;
            session_id?: string;
          };
          if (evt.session_id !== undefined) {
            sessionId = evt.session_id;
          }
          // Beberapa mesin mengirim reasoning pada field terpisah. Ditangkap
          // bila ada; hermes v0.23 tidak mengirimnya, jadi nilainya kosong.
          const rsn =
            (evt as { reasoning?: string; reasoning_content?: string }).reasoning ??
            (evt as { reasoning_content?: string }).reasoning_content;
          if (typeof rsn === 'string' && rsn.length > 0) {
            reasoning += rsn;
          }
          if ((evt as { type?: string }).type === 'result') {
            const tf = (evt as { text?: string }).text;
            if (typeof tf === 'string' && tf.trim().length > 0) {
              teksFinal = tf;
            }
          }
          // Event `result` membawa pemakaian token turn ini.
          const t = (evt as { tokens?: { input?: number; output?: number; total?: number } }).tokens;
          if (t !== undefined) {
            token = { input: t.input ?? 0, output: t.output ?? 0, total: t.total ?? 0 };
          }
          const tipe = (evt as { type?: string }).type;
          if (tipe === 'tool_use') {
            const e = evt as {
              name?: string;
              tool_call_id?: string;
              input?: unknown;
            };
            const id = e.tool_call_id ?? crypto.randomUUID();
            const nama = e.name ?? 'tool';
            const args = JSON.stringify(e.input ?? {}).slice(0, 300);
            alatBerjalan.set(id, { name: nama, args });
            options.onTool?.({ id, name: nama, args, output: null, selesai: false });
            if (nama === 'todo_list') {
              const daftar = (e.input as { todos?: unknown } | undefined)?.todos;
              if (Array.isArray(daftar)) {
                todos = daftar as TodoItem[];
              }
            }
            continue;
          }
          if (tipe === 'tool_result') {
            const e = evt as {
              name?: string;
              tool_call_id?: string;
              output?: string;
            };
            const id = e.tool_call_id ?? '';
            const info = alatBerjalan.get(id);
            const output = e.output ?? '';
            options.onTool?.({
              id,
              name: e.name ?? info?.name ?? 'tool',
              args: info?.args ?? '',
              output: output.slice(0, 500),
              selesai: true,
            });
            if ((e.name ?? info?.name) === 'todo_list') {
              try {
                const parsed = JSON.parse(output) as { todos?: unknown };
                if (Array.isArray(parsed.todos)) {
                  todos = parsed.todos as TodoItem[];
                }
              } catch {
                // output bukan JSON: abaikan
              }
            }
            continue;
          }

          const potongan = evt.delta ?? evt.text;
          if (typeof potongan !== 'string' || potongan.length === 0) {
            continue;
          }
          // CLI mengirim teks yang sama dua kali pada beberapa event (delta lalu
          // hasil akhir). Lewati bila potongan sudah menjadi bagian akhir teks.
          if (potongan === teks || teks.endsWith(potongan)) {
            continue;
          }
          teks += potongan;
          options.onDelta(potongan);
        } catch {
          // baris bukan JSON: anggap teks biasa
          teks += line;
          options.onDelta(line);
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
    });

    child.on('error', reject);
    child.on('close', (code) => {
      options.signal?.removeEventListener('abort', bunuh);
      if (options.signal?.aborted === true) {
        resolve();
        return;
      }
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`hermes keluar dengan kode ${code}: ${stderr.slice(0, 300)}`));
    });
  });

  // Fallback: bila stream tidak mengirim session id, baca dari folder sesi CLI.
  if (sessionId === null) {
    sessionId = sesiTerbaru();
  }
  // Teks final menang atas akumulasi delta (hindari laporan ganda).
  return {
    text: teksFinal ?? teks,
    sessionId,
    tokens: token,
    todos,
    reasoning: reasoning.trim().length > 0 ? reasoning.trim() : null,
  };
}

/** Id sesi hermes terbaru (berdasarkan waktu ubah) sebagai cadangan resume. */
function sesiTerbaru(): string | null {
  try {
    const dir = join(hermesHome(), 'sessions');
    if (!existsSync(dir)) return null;
    const { readdirSync, statSync } = require('node:fs') as typeof import('node:fs');
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    const teratas = files[0]?.f;
    if (teratas === undefined) return null;
    const data = JSON.parse(readFileSync(join(dir, teratas), 'utf-8')) as { id?: string };
    return typeof data.id === 'string' ? data.id : null;
  } catch {
    return null;
  }
}
