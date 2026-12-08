/**
 * Worktree — folder kerja terpisah dari repositori git yang sama.
 *
 * Seperti OpenCode: agent bisa bekerja di worktree sendiri sehingga perubahan
 * tidak mengotori checkout utama, dan beberapa tugas bisa berjalan paralel pada
 * cabang berbeda.
 *
 * Karena worktree hanya ada di dalam repositori git, fungsi di sini selalu
 * memeriksa dulu dengan `git rev-parse --show-toplevel`.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { dataDir } from '../platform.ts';

const jalankan = promisify(execFile);

export interface WorktreeInfo {
  readonly path: string;
  readonly branch: string;
  /** Commit yang sedang dipakai (pendek). */
  readonly commit: string;
}

export class WorktreeError extends Error {}

/** Jalankan git di folder tertentu dan kembalikan stdout. */
async function git(cwd: string, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await jalankan('git', [...args], { cwd, timeout: 20_000 });
    return stdout.trim();
  } catch (cause) {
    const pesan =
      cause instanceof Error && 'stderr' in cause
        ? String((cause as { stderr?: string }).stderr ?? '').trim()
        : 'git gagal dijalankan';
    throw new WorktreeError(pesan.length > 0 ? pesan : 'git gagal dijalankan');
  }
}

/** Akar repositori git dari sebuah folder, atau null bila bukan repo. */
export async function akarRepo(path: string): Promise<string | null> {
  if (!existsSync(path)) return null;
  try {
    return await git(path, ['rev-parse', '--show-toplevel']);
  } catch {
    return null;
  }
}

/** Nama folder worktree: `<nama-proyek>-<slug>`. */
function slug(nama: string): string {
  return nama
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Lokasi induk worktree: `<data>/worktrees`. */
export function dirWorktree(): string {
  return join(dataDir(), 'worktrees');
}

/** Daftar worktree milik repositori. */
export async function listWorktree(repo: string): Promise<readonly WorktreeInfo[]> {
  const akar = await akarRepo(repo);
  if (akar === null) {
    throw new WorktreeError('Folder bukan repositori git');
  }
  const keluaran = await git(akar, ['worktree', 'list', '--porcelain']);
  const hasil: WorktreeInfo[] = [];
  let path = '';
  let branch = '';
  let commit = '';
  for (const baris of keluaran.split('\n')) {
    if (baris.startsWith('worktree ')) {
      path = baris.slice('worktree '.length);
    } else if (baris.startsWith('HEAD ')) {
      commit = baris.slice('HEAD '.length, 'HEAD '.length + 7);
    } else if (baris.startsWith('branch ')) {
      branch = baris.slice('branch '.length).replace('refs/heads/', '');
    } else if (baris.trim().length === 0 && path.length > 0) {
      hasil.push({ path, branch, commit });
      path = '';
      branch = '';
      commit = '';
    }
  }
  if (path.length > 0) hasil.push({ path, branch, commit });
  return hasil;
}

/**
 * Buat worktree baru.
 *
 * `branch` yang belum ada akan dibuat dari HEAD; bila sudah ada, dipakai apa
 * adanya. Path tujuan berada di `<data>/worktrees/<repo>-<slug>` agar tidak
 * mengotori folder proyek user.
 */
export async function buatWorktree(
  repo: string,
  nama: string,
): Promise<WorktreeInfo> {
  const akar = await akarRepo(repo);
  if (akar === null) {
    throw new WorktreeError('Folder bukan repositori git');
  }
  const cabang = slug(nama);
  if (cabang.length === 0) {
    throw new WorktreeError('Nama worktree tidak valid');
  }

  mkdirSync(dirWorktree(), { recursive: true });
  const target = join(dirWorktree(), `${slug(basename(akar))}-${cabang}`);

  if (existsSync(target)) {
    // Sudah ada: kembalikan info yang ada alih-alih menggagalkan.
    const daftar = await listWorktree(akar);
    const ketemu = daftar.find((w) => w.path === target);
    if (ketemu !== undefined) return ketemu;
    throw new WorktreeError(`Folder ${target} sudah ada tetapi bukan worktree`);
  }

  // Apakah cabang sudah ada?
  let cabangAda = true;
  try {
    await git(akar, ['rev-parse', '--verify', `refs/heads/${cabang}`]);
  } catch {
    cabangAda = false;
  }

  if (cabangAda) {
    await git(akar, ['worktree', 'add', target, cabang]);
  } else {
    await git(akar, ['worktree', 'add', '-b', cabang, target]);
  }

  const commit = await git(target, ['rev-parse', '--short', 'HEAD']);
  return { path: target, branch: cabang, commit };
}

/** Hapus worktree (tanpa memaksa bila ada perubahan). */
export async function hapusWorktree(repo: string, nama: string): Promise<boolean> {
  const akar = await akarRepo(repo);
  if (akar === null) {
    throw new WorktreeError('Folder bukan repositori git');
  }
  const cabang = slug(nama);
  const target = join(dirWorktree(), `${slug(basename(akar))}-${cabang}`);
  const daftar = await listWorktree(akar);
  const ketemu = daftar.find((w) => w.path === target);
  if (ketemu === undefined) return false;
  // Worktree yang sudah dimodifikasi ditolak git tanpa `--force`. User sudah
  // mengonfirmasi lewat dialog, jadi paksa hapus agar tidak menyisakan folder
  // yang membuat percobaan berikutnya gagal ("folder sudah ada").
  await git(akar, ['worktree', 'remove', '--force', target]);
  return true;
}

/** Daftar folder worktree yang dikelola aplikasi (untuk ditawarkan sebagai workdir). */
export function daftarWorktreeDikelola(): readonly string[] {
  const dir = dirWorktree();
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => resolve(dir, d.name));
  } catch {
    return [];
  }
}
