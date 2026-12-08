/**
 * Diff sederhana berbasis baris (algoritma LCS).
 *
 * Dipakai file pane untuk menunjukkan perubahan yang dibuat agent. Implementasi
 * sengaja kecil dan tanpa dependensi: cukup untuk diff teks sumber maupun
 * konfigurasi, dengan batas ukuran agar tidak memakan memori.
 */
export type DiffKind = 'equal' | 'add' | 'remove';

export interface DiffLine {
  readonly kind: DiffKind;
  readonly text: string;
  /** Nomor baris versi lama (1-based), null untuk baris tambahan. */
  readonly oldLine: number | null;
  /** Nomor baris versi baru (1-based), null untuk baris yang dihapus. */
  readonly newLine: number | null;
}

export interface DiffStats {
  readonly added: number;
  readonly removed: number;
}

/** Batas baris agar diff tidak meledak untuk file raksasa. */
const MAX_LINES = 5_000;

function splitLines(text: string): string[] {
  if (text.length === 0) {
    return [];
  }
  return text.replace(/\r\n/g, '\n').split('\n');
}

/** Isi tabel LCS (m+1)x(n+1) untuk dua daftar baris. */
function buildLcsTable(oldLines: readonly string[], newLines: readonly string[]): Uint32Array[] {
  const rows = oldLines.length + 1;
  const cols = newLines.length + 1;
  const table: Uint32Array[] = Array.from({ length: rows }, () => new Uint32Array(cols));

  for (let i = oldLines.length - 1; i >= 0; i -= 1) {
    const current = table[i];
    const next = table[i + 1];
    if (current === undefined || next === undefined) {
      continue;
    }
    for (let j = newLines.length - 1; j >= 0; j -= 1) {
      current[j] =
        oldLines[i] === newLines[j]
          ? (next[j + 1] ?? 0) + 1
          : Math.max(next[j] ?? 0, current[j + 1] ?? 0);
    }
  }

  return table;
}

/** Langkah satu posisi saat kedua sisi belum habis. */
function stepDiff(
  oldLines: readonly string[],
  newLines: readonly string[],
  table: Uint32Array[],
  i: number,
  j: number,
): { readonly line: DiffLine; readonly nextI: number; readonly nextJ: number } {
  if (oldLines[i] === newLines[j]) {
    return {
      line: { kind: 'equal', text: oldLines[i] ?? '', oldLine: i + 1, newLine: j + 1 },
      nextI: i + 1,
      nextJ: j + 1,
    };
  }

  const down = table[i + 1]?.[j] ?? 0;
  const right = table[i]?.[j + 1] ?? 0;

  return down >= right
    ? {
        line: { kind: 'remove', text: oldLines[i] ?? '', oldLine: i + 1, newLine: null },
        nextI: i + 1,
        nextJ: j,
      }
    : {
        line: { kind: 'add', text: newLines[j] ?? '', oldLine: null, newLine: j + 1 },
        nextI: i,
        nextJ: j + 1,
      };
}

/**
 * Bandingkan dua teks baris demi baris.
 * Hasil selalu berurutan sesuai versi baru, dengan baris hapus menempel
 * sebelum baris pengganti.
 */
export function diffLines(before: string, after: string): readonly DiffLine[] {
  const oldLines = splitLines(before).slice(0, MAX_LINES);
  const newLines = splitLines(after).slice(0, MAX_LINES);
  const table = buildLcsTable(oldLines, newLines);

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;

  while (i < oldLines.length && j < newLines.length) {
    const step = stepDiff(oldLines, newLines, table, i, j);
    result.push(step.line);
    i = step.nextI;
    j = step.nextJ;
  }

  // Sisa baris di salah satu sisi.
  for (; i < oldLines.length; i += 1) {
    result.push({ kind: 'remove', text: oldLines[i] ?? '', oldLine: i + 1, newLine: null });
  }
  for (; j < newLines.length; j += 1) {
    result.push({ kind: 'add', text: newLines[j] ?? '', oldLine: null, newLine: j + 1 });
  }

  return result;
}

export function diffStats(lines: readonly DiffLine[]): DiffStats {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.kind === 'add') {
      added += 1;
    } else if (line.kind === 'remove') {
      removed += 1;
    }
  }
  return { added, removed };
}
