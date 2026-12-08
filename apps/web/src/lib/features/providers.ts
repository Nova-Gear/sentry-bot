/**
 * Nama tampilan provider.
 *
 * Dipakai SEMUA tempat yang menampilkan id provider (wizard, panel pengaturan,
 * dsb.), agar tidak ada lagi id teknis seperti `openai-codex` yang tampil mentah
 * dan tidak konsisten kapitalisasinya.
 */
const LABEL: Record<string, string> = {
  nous: 'Nous',
  anthropic: 'Anthropic',
  'openai-codex': 'OpenAI Codex',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  custom: 'Lainnya',
};

/** Kapitalkan huruf pertama untuk id yang tidak terdaftar. */
function rapi(id: string): string {
  if (id.length === 0) return id;
  return id
    .split(/[-_]/)
    .filter(Boolean)
    .map((bagian) => bagian.charAt(0).toUpperCase() + bagian.slice(1))
    .join(' ');
}

/** Label yang enak dibaca untuk id provider. */
export function labelProvider(id: string): string {
  return LABEL[id] ?? rapi(id);
}
