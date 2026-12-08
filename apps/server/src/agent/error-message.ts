/**
 * Mengubah pesan error mentah dari gateway/provider menjadi pesan yang
 * bisa dipakai user. Provider mengirim JSON panjang; UI cukup menampilkan
 * inti masalah + langkah berikut.
 */
interface ProviderErrorShape {
  readonly error?: { readonly message?: unknown; readonly type?: unknown; readonly code?: unknown };
}

const MAX_LENGTH = 320;

/** Ambil pesan dari JSON error OpenAI-style, kalau ada. */
function extractFromJson(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) {
    return null;
  }
  try {
    const parsed = JSON.parse(text.slice(start)) as ProviderErrorShape;
    const message = parsed.error?.message;
    if (typeof message === 'string' && message.length > 0) {
      return message;
    }
  } catch {
    return null;
  }
  return null;
}

function detectHttpStatus(text: string): string | null {
  const match =
    /\bgateway\s+(\d{3})\b/.exec(text) ??
    /Error code:\s*(\d{3})/.exec(text) ??
    /\bHTTP\s*(\d{3})\b/.exec(text) ??
    /\b(4\d{2}|5\d{2})\b/.exec(text);
  return match?.[1] ?? null;
}

function hintFor(message: string, status: string | null): string {
  const lower = message.toLowerCase();
  if (status === '401' || lower.includes('invalid api key') || lower.includes('unauthorized')) {
    return 'API key ditolak. Periksa lagi key provider-nya.';
  }
  if (status === '402' || lower.includes('insufficient') || lower.includes('credit')) {
    return 'Saldo/kredit akun provider habis.';
  }
  if (status === '403' || lower.includes('banned') || lower.includes('permission')) {
    return 'Akun provider menolak akses (403). Cek status akun dan penagihan.';
  }
  if (status === '429' || lower.includes('rate limit')) {
    return 'Kena rate limit provider. Tunggu sebentar lalu coba lagi.';
  }
  return '';
}

/** Error yang terjadi karena user sendiri menekan hentikan. */
function isUserAbort(lower: string): boolean {
  return (
    lower.includes('operation was aborted') ||
    lower.includes('aborted') ||
    lower.includes('aborterror') ||
    lower.includes('cancelled') ||
    lower.includes('canceled')
  );
}

/** Ringkas pesan error untuk ditampilkan di UI. */
export function humanizeError(raw: string): string {
  const status = detectHttpStatus(raw);
  const fromJson = extractFromJson(raw);
  const core = (fromJson ?? raw).replace(/\s+/g, ' ').trim();
  const lower = core.toLowerCase();

  // Hentikan oleh user bukan "error": beri pesan yang tenang, bukan
  // "The operation was aborted." yang teknis dan terasa seperti kerusakan.
  if (isUserAbort(lower)) {
    return 'Dihentikan.';
  }

  const short = core.length > MAX_LENGTH ? `${core.slice(0, MAX_LENGTH)}…` : core;
  const hint = hintFor(core, status);

  return hint.length > 0 ? `${hint} (${short})` : short;
}
