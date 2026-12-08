/**
 * Cli arg parse (minimal, tanpa dependency).
 * Hanya membaca flag `--key=value` / `--flag` yang dipakai proyek ini.
 */
export function readFlag(argv: readonly string[], name: string): string | null {
  const prefix = `--${name}=`;
  for (const item of argv) {
    if (item.startsWith(prefix)) {
      return item.slice(prefix.length);
    }
  }
  return null;
}

export function hasFlag(argv: readonly string[], name: string): boolean {
  return argv.includes(`--${name}`);
}
