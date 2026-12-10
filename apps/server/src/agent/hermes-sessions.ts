/**
 * Klien API sesi hermes — **sumber kebenaran riwayat percakapan**.
 *
 * Aplikasi ini hanya menampilkan. Riwayat, judul, pemadatan konteks, tool, dan
 * SOUL semuanya dimiliki hermes:
 *
 * - `GET    /api/sessions`                  daftar sesi (mendukung `sources`, `limit`, `offset`)
 * - `GET    /api/sessions/{id}`             detail satu sesi
 * - `GET    /api/sessions/{id}/messages`    seluruh pesan (termasuk tool call & reasoning)
 * - `PATCH  /api/sessions/{id}`             ubah judul / pin / arsip
 * - `DELETE /api/sessions/{id}`             hapus sesi
 *
 * Kontrak diambil dari `hermes_cli/web_routers/sessions.py`. Dipakai lewat HTTP
 * ke gateway lokal (`hermes gateway`, port 8642) yang sudah kita jalankan.
 */
import { gatewayBaseUrl } from '../agent/gateway-process.ts';

/** Penanda sesi milik aplikasi ini (dikirim lewat `--source` pada CLI). */
export const SUMBER_APP = 'oneshot';

export interface SesiHermes {
  readonly id: string;
  readonly title: string | null;
  readonly preview: string;
  readonly message_count: number;
  readonly last_active: number;
  readonly pinned: boolean;
  readonly source: string;
  /** Model yang dipakai sesi (dari hermes). */
  readonly model: string;
  readonly input_tokens: number;
  readonly output_tokens: number;
  /** Induk sesi ini bila ia subagent, atau null. */
  readonly parent_session_id: string | null;
  /** Perkiraan biaya sesi (USD) menurut hermes. */
  readonly estimated_cost_usd: number;
  readonly tool_call_count: number;
}

export interface PesanHermes {
  readonly id: string;
  readonly role: string;
  readonly content: string;
  readonly reasoning: string | null;
  readonly tool_name: string | null;
  readonly tool_calls: readonly { readonly name?: string; readonly arguments?: string }[] | null;
  readonly timestamp: number;
}

export interface HalamanSesi {
  readonly sessions: readonly SesiHermes[];
  readonly hasMore: boolean;
}

interface OpsiGateway {
  readonly port: number;
  readonly apiKey: string;
}

function headers(apiKey: string): Record<string, string> {
  return apiKey.length === 0
    ? { Accept: 'application/json' }
    : { Accept: 'application/json', Authorization: `Bearer ${apiKey}` };
}

function url(port: number, path: string): string {
  return `${gatewayBaseUrl(port)}${path}`;
}

/** Petakan satu baris mentah `/api/sessions` ke bentuk yang dipakai UI. */
function keSesi(raw: Record<string, unknown>): SesiHermes {
  const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  return {
    id: str(raw['id']),
    title: typeof raw['title'] === 'string' ? raw['title'] : null,
    preview: str(raw['preview']),
    message_count: num(raw['message_count']),
    last_active: num(raw['last_active']),
    pinned: raw['pinned'] === true,
    source: str(raw['source']),
    model: str(raw['model']),
    input_tokens: num(raw['input_tokens']),
    output_tokens: num(raw['output_tokens']),
    parent_session_id: typeof raw['parent_session_id'] === 'string' ? raw['parent_session_id'] : null,
    estimated_cost_usd: num(raw['estimated_cost_usd']),
    tool_call_count: num(raw['tool_call_count']),
  };
}

/**
 * Daftar sesi milik aplikasi ini.
 *
 * `sources` membatasi ke sesi yang dibuat lewat CLI kita, sehingga sesi
 * hermes lain (interaktif, cron, profile lain) tidak ikut tampil di sidebar.
 */
export async function daftarSesi(
  opsi: OpsiGateway,
  batas = 50,
  offset = 0,
): Promise<HalamanSesi> {
  const q = new URLSearchParams({
    sources: SUMBER_APP,
    limit: String(batas),
    offset: String(offset),
    order: 'recent',
  });
  const res = await fetch(url(opsi.port, `/api/sessions?${q.toString()}`), {
    headers: headers(opsi.apiKey),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) {
    throw new Error(`hermes ${res.status}: gagal membaca daftar sesi`);
  }
  const body = (await res.json()) as { data?: unknown; has_more?: unknown };
  const rows = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
  return {
    sessions: rows.map(keSesi).filter((s) => s.id.length > 0),
    hasMore: body.has_more === true,
  };
}

/**
 * Seluruh pesan satu sesi dari hermes.
 *
 * `include_compacted` menyertakan pesan yang sudah dipadatkan konteksnya.
 * Riwayat tidak pernah dihapus oleh pemadatan (lihat `protect_last_n` di
 * config hermes), jadi tampilan tetap utuh.
 */
export async function pesanSesi(opsi: OpsiGateway, sessionId: string): Promise<readonly PesanHermes[]> {
  const q = new URLSearchParams({ include_compacted: 'true', limit: '500', offset: '0' });
  const res = await fetch(
    url(opsi.port, `/api/sessions/${encodeURIComponent(sessionId)}/messages?${q.toString()}`),
    { headers: headers(opsi.apiKey), signal: AbortSignal.timeout(10_000) },
  );
  if (!res.ok) {
    throw new Error(`hermes ${res.status}: gagal membaca pesan sesi`);
  }
  const body = (await res.json()) as { data?: unknown; messages?: unknown };
  const rowsRaw = body.data ?? body.messages;
  const rows = Array.isArray(rowsRaw) ? (rowsRaw as Record<string, unknown>[]) : [];
  return rows.map((r) => ({
    id: typeof r['id'] === 'string' ? r['id'] : crypto.randomUUID(),
    role: typeof r['role'] === 'string' ? r['role'] : 'assistant',
    content: typeof r['content'] === 'string' ? r['content'] : '',
    reasoning: typeof r['reasoning'] === 'string' ? r['reasoning'] : null,
    tool_name: typeof r['tool_name'] === 'string' ? r['tool_name'] : null,
    tool_calls: Array.isArray(r['tool_calls'])
      ? (r['tool_calls'] as { name?: string; arguments?: string }[])
      : null,
    timestamp: typeof r['timestamp'] === 'number' ? r['timestamp'] : Date.now(),
  }));
}

/** Ubah judul sesi di hermes. */
export async function ubahJudul(opsi: OpsiGateway, sessionId: string, title: string): Promise<void> {
  const res = await fetch(url(opsi.port, `/api/sessions/${encodeURIComponent(sessionId)}`), {
    method: 'PATCH',
    headers: { ...headers(opsi.apiKey), 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) {
    throw new Error(`hermes ${res.status}: gagal mengubah judul sesi`);
  }
}

/** Hapus sesi beserta riwayatnya di hermes. */
export async function hapusSesi(opsi: OpsiGateway, sessionId: string): Promise<void> {
  const res = await fetch(url(opsi.port, `/api/sessions/${encodeURIComponent(sessionId)}`), {
    method: 'DELETE',
    headers: headers(opsi.apiKey),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`hermes ${res.status}: gagal menghapus sesi`);
  }
}

/** Satu skill milik hermes. */
export interface SkillHermes {
  readonly name: string;
  readonly description: string;
  readonly category: string | null;
}

/**
 * Daftar skill hermes (`GET /v1/skills`).
 *
 * Skills dikelola hermes (`hermes skills install/list`). Aplikasi hanya
 * menampilkannya; tidak menyimpan salinan.
 */
export async function daftarSkill(opsi: OpsiGateway): Promise<readonly SkillHermes[]> {
  const res = await fetch(url(opsi.port, '/v1/skills'), {
    headers: headers(opsi.apiKey),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`hermes ${res.status}: gagal membaca skills`);
  }
  const body = (await res.json()) as { data?: unknown };
  const rows = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
  return rows
    .filter((r) => typeof r['name'] === 'string')
    .map((r) => ({
      name: String(r['name']),
      description: typeof r['description'] === 'string' ? r['description'] : '',
      category: typeof r['category'] === 'string' ? r['category'] : null,
    }));
}

/** Ubah status pin sesi di hermes (`PATCH /api/sessions/{id}`). */
export async function setPin(opsi: OpsiGateway, sessionId: string, pinned: boolean): Promise<void> {
  const res = await fetch(url(opsi.port, `/api/sessions/${encodeURIComponent(sessionId)}`), {
    method: 'PATCH',
    headers: { ...headers(opsi.apiKey), 'Content-Type': 'application/json' },
    body: JSON.stringify({ pinned }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) {
    throw new Error(`hermes ${res.status}: gagal mengubah pin sesi`);
  }
}

/** Detail satu sesi di hermes (biaya, token, jumlah tool). */
export async function detailSesi(opsi: OpsiGateway, sessionId: string): Promise<SesiHermes | null> {
  const res = await fetch(url(opsi.port, `/api/sessions/${encodeURIComponent(sessionId)}`), {
    headers: headers(opsi.apiKey),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { session?: Record<string, unknown> };
  return body.session === undefined ? null : keSesi(body.session);
}

/**
 * Jumlah sesi anak (subagent) untuk satu sesi induk.
 *
 * Hermes menyimpan `parent_session_id` (GAP.md §1). Yang bisa dilakukan hanya
 * **mendaftar/hitung** — bukan timeline inline, karena event alur anak tidak
 * tersedia (GAP.md P2).
 *
 * Dihitung dari daftar sesi yang sudah dimuat, tanpa permintaan tambahan.
 */
export function hitungAnak(semua: readonly SesiHermes[], indukId: string): number {
  return semua.filter((s) => s.parent_session_id === indukId).length;
}
