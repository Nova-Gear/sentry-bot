/**
 * Shell sekali-jalan untuk perintah `!` di prompt (pola OpenCode).
 *
 * Beda dengan `tools/terminal.ts` yang membuka PTY interaktif: di sini perintah
 * dijalankan sekali, keluarannya dikembalikan, lalu selesai. Hasilnya disimpan
 * ke sesi supaya user melihat output tanpa perlu memanggil model.
 *
 * Keamanan: perintah dijalankan di folder kerja sesi, TANPA shell login, dan
 * dengan batas waktu. Perintah berbahaya tetap perlu disadari user karena ini
 * aksi langsung — bukan lewat approval agent.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const jalankan = promisify(execFile);

export interface HasilShell {
  readonly perintah: string;
  readonly keluaran: string;
  readonly exitCode: number;
  readonly durasiMs: number;
  readonly terpotong: boolean;
}

/** Batas keluaran agar sesi tidak dibanjiri. */
const BATAS_KELUARAN = 20_000;
const BATAS_WAKTU_MS = 60_000;

/**
 * Jalankan perintah shell di folder tertentu.
 *
 * Memakai `/bin/sh -lc` agar PATH seperti di terminal biasa tersedia (mis. `git`,
 * `bun`), tetapi `cwd` tetap folder sesi sehingga perilakunya sama dengan `!`
 * di harness lain.
 */
export async function jalankanShell(perintah: string, workdir: string): Promise<HasilShell> {
  const mulai = Date.now();
  const teks = perintah.trim();
  if (teks.length === 0) {
    return {
      perintah: teks,
      keluaran: '',
      exitCode: 1,
      durasiMs: 0,
      terpotong: false,
    };
  }

  try {
    const { stdout, stderr } = await jalankan('/bin/sh', ['-lc', teks], {
      cwd: workdir,
      timeout: BATAS_WAKTU_MS,
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, PAGER: 'cat', GIT_PAGER: 'cat' },
    });
    const gabung = [stdout, stderr].filter((s) => s.length > 0).join('\n').trimEnd();
    return {
      perintah: teks,
      keluaran: gabung.slice(0, BATAS_KELUARAN),
      exitCode: 0,
      durasiMs: Date.now() - mulai,
      terpotong: gabung.length > BATAS_KELUARAN,
    };
  } catch (cause) {
    const e = cause as {
      stdout?: string;
      stderr?: string;
      code?: number | string;
      killed?: boolean;
      message?: string;
    };
    const gabung = [e.stdout ?? '', e.stderr ?? ''].filter((s) => s.length > 0).join('\n');
    const keluaran = gabung.length > 0 ? gabung : (e.message ?? 'perintah gagal');
    return {
      perintah: teks,
      keluaran: keluaran.slice(0, BATAS_KELUARAN),
      exitCode: typeof e.code === 'number' ? e.code : 1,
      durasiMs: Date.now() - mulai,
      terpotong: keluaran.length > BATAS_KELUARAN,
    };
  }
}
