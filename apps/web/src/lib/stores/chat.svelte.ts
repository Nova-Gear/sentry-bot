/**
 * Store chat: pesan, status busy, dan sesi aktif.
 *
 * Satu-satunya tempat yang menulis state chat. Komponen hanya membaca dan
 * memanggil aksi di sini.
 */
import type {
  ActivityItem,
  ApprovalChoiceValue,
  ChatAttachment,
  ChatMessage,
  TodoItemSummary,
  SessionSummary,
  WsApprovalRequestEvent,
  WsServerEvent,
} from '@sentry-bot/shared-types';
import { sendCommand, subscribeChat } from '../api/chat-socket.ts';
import { apiDelete, apiGet, apiPost } from '../api/client.ts';

interface SessionListPayload {
  readonly sessions: readonly SessionSummary[];
  readonly activeId: string | null;
}

let messages = $state<ChatMessage[]>([]);
let sessions = $state<SessionSummary[]>([]);
let activeId = $state<string | null>(null);
let busy = $state(false);
let error = $state<string | null>(null);
let approval = $state<WsApprovalRequestEvent | null>(null);
let activity = $state<ActivityItem[]>([]);
let todos = $state<readonly TodoItemSummary[]>([]);

/**
 * Penantian konfirmasi server bahwa pesan user diterima.
 *
 * `sendCommand` hanya menaruh pesan di socket; server bisa menolaknya sesudah
 * itu (mis. "Sesi tidak ditemukan"). Tanpa menunggu `user-message`/`error`,
 * composer mengosongkan tulisan lebih dulu sehingga teks panjang user hilang.
 */
let tungguKonfirmasi: {
  readonly sessionId: string;
  readonly resolve: () => void;
  readonly reject: (cause: Error) => void;
  readonly timeout: ReturnType<typeof setTimeout>;
} | null = null;

/** Lama menunggu konfirmasi sebelum dianggap gagal (ms). */
const BATAS_KONFIRMASI = 15_000;

/**
 * Selesaikan penantian konfirmasi.
 *
 * `sessionId` menunjukkan sesi yang disebut event. Bila berbeda dari sesi yang
 * sedang dikirimi, event itu milik sesi lain (mis. layar baru dimuat) dan tidak
 * boleh dianggap konfirmasi — dulu ini membuat pesan yang berhasil terkirim
 * tetap dilaporkan gagal.
 */
function selesaikanKonfirmasi(sessionId: string | null, gagal?: string): void {
  const t = tungguKonfirmasi;
  if (t === null) return;
  if (sessionId !== null && sessionId !== t.sessionId) return;
  tungguKonfirmasi = null;
  clearTimeout(t.timeout);
  if (gagal === undefined) t.resolve();
  else t.reject(new Error(gagal));
}

function appendDelta(messageId: string, delta: string): void {
  messages = messages.map((message) => {
    if (message.id !== messageId) {
      return message;
    }
    const first = message.blocks[0];
    const text = first?.type === 'text' ? first.text : '';
    return { ...message, blocks: [{ type: 'text' as const, text: text + delta }] };
  });
}

/**
 * Ambil ulang pesan sesi aktif dari server setelah turn selesai.
 *
 * Selama streaming teks diakumulasi dari `delta`; potongan itu kadang tiba
 * tanpa pemisah baris sehingga butir daftar tergabung di layar padahal data
 * tersimpan benar. Setelah selesai, server punya teks final yang utuh.
 *
 * Hanya mengganti `messages` bila jumlahnya cocok, agar tidak menghapus pesan
 * yang baru saja ditambahkan secara lokal.
 */
async function sinkronkanPesan(): Promise<void> {
  const id = activeId;
  if (id === null) return;
  const detail = await apiGet<{ messages?: readonly ChatMessage[] }>(
    `/api/session?id=${encodeURIComponent(id)}`,
  );
  if (activeId !== id) return;
  const server = detail.messages ?? [];
  if (server.length === 0) return;
  // Cocokkan per-id, bukan jumlah: DOM bisa memuat pesan dari render lama.
  // Server adalah sumber kebenaran untuk teks final setiap pesan.
  const peta = new Map(server.map((m) => [m.id, m]));
  messages = messages.map((lokal) => {
    const segar = peta.get(lokal.id);
    if (segar === undefined) return lokal;
    const teksLama = lokal.blocks
      .filter((b) => b.type === 'text')
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('');
    const teksBaru = segar.blocks
      .filter((b) => b.type === 'text')
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('');
    return teksBaru === teksLama ? lokal : segar;
  });
  // Tambahkan pesan server yang belum ada di DOM.
  const ada = new Set(messages.map((m) => m.id));
  for (const m of server) if (!ada.has(m.id)) messages = [...messages, m];
}

function handleEvent(event: WsServerEvent): void {
  switch (event.type) {
    case 'ready':
      busy = event.busy;
      break;
    case 'busy':
      busy = event.busy;
      break;
    case 'user-message':
      // Server menerima pesan: composer boleh mengosongkan tulisan.
      selesaikanKonfirmasi(event.sessionId);
      messages = [
        ...messages,
        {
          id: event.messageId,
          role: 'user',
          blocks: [{ type: 'text', text: event.text }],
          createdAt: Date.now(),
        },
      ];
      error = null;
      // Judul sesi di-set server dari pesan pertama; tarik ulang daftar agar
      // sidebar tidak tetap menampilkan "Chat baru".
      void refreshSessions().catch(() => undefined);
      break;
    case 'assistant-start':
      messages = [
        ...messages,
        {
          id: event.messageId,
          role: 'assistant',
          blocks: [{ type: 'text', text: '' }],
          createdAt: Date.now(),
        },
      ];
      break;
    case 'assistant-delta':
      appendDelta(event.messageId, event.delta);
      break;
    case 'activity': {
      // Satu tool call mengirim start lalu end dengan id sama: perbarui, jangan duplikasi.
      const exists = activity.some((item) => item.id === event.item.id);
      activity = exists
        ? activity.map((item) => (item.id === event.item.id ? event.item : item))
        : [...activity, event.item];
      break;
    }
    case 'approval-request':
      approval = event;
      break;
    case 'approval-resolved':
      approval = null;
      break;
    case 'error':
      // Penolakan server (mis. "Sesi tidak ditemukan") harus sampai ke
      // composer agar tulisan user tidak hilang.
      selesaikanKonfirmasi(event.sessionId ?? null, event.message);
      error = event.message;
      // Run yang gagal tidak selalu mengirim `busy:false`. Tanpa ini composer
      // terkunci permanen ("hentikan" terus tampil) sampai halaman di-reload.
      busy = false;
      break;
    case 'assistant-done':
      busy = false;
      // messageCount/sort di sidebar ikut berubah setelah jawaban selesai.
      void refreshSessions().catch(() => undefined);
      /**
       * Sinkronkan teks akhir dari server.
       *
       * Selama streaming teks diakumulasi dari potongan `delta`, dan potongan
       * itu kadang tidak membawa pemisah baris sehingga beberapa butir daftar
       * tergabung di tampilan walau data tersimpan sudah benar. Mengambil ulang
       * pesan setelah selesai membuat tampilan sama persis dengan yang disimpan.
       */
      void sinkronkanPesan().catch(() => undefined);
      break;
    default:
      break;
  }
}
export const chat = {
  get todos(): readonly TodoItemSummary[] {
    return [...(todos ?? [])];
  },
  get messages(): readonly ChatMessage[] {
    return messages;
  },
  get sessions(): readonly SessionSummary[] {
    return sessions;
  },
  get activeId(): string | null {
    return activeId;
  },
  get busy(): boolean {
    return busy;
  },
  get error(): string | null {
    return error;
  },
  get approval(): WsApprovalRequestEvent | null {
    return approval;
  },
  get activity(): readonly ActivityItem[] {
    return activity;
  },
};

export function initChat(): () => void {
  return subscribeChat(handleEvent);
}

interface SessionDetailPayload {
  readonly messages: readonly ChatMessage[];
  readonly activity?: readonly ActivityItem[];
}

/** Muat pesan + activity sebuah sesi dari server. */
async function loadSessionMessages(id: string): Promise<void> {
  const detail = await apiGet<SessionDetailPayload>(`/api/session?id=${encodeURIComponent(id)}`);
  messages = [...detail.messages];
  activity = [...(detail.activity ?? [])];
  todos = detail.todos ?? [];
}

export async function refreshSessions(): Promise<void> {
  const payload = await apiGet<SessionListPayload>('/api/sessions');
  sessions = [...payload.sessions];
  // `activeId` milik KLIEN ini, bukan milik server.
  //
  // Sebelumnya nilai dari server menimpa pilihan lokal setiap kali daftar
  // disegarkan. Karena server menyimpan SATU sesi aktif global, membuka chat di
  // jendela lain membuat jendela ini berpindah sesi sendiri — dan pesan yang
  // diketik di sini masuk ke chat jendela lain. Sekarang sesi aktif hanya
  // berubah bila klien memilihnya.
  const previous = activeId;
  if (activeId === null) {
    activeId = payload.activeId;
  }

  // Jaga-jaga: sesi aktif bisa saja sudah tidak ada (dihapus di proses lain,
  // atau data lama). Tanpa ini UI berulang kali meminta sesi yang hilang dan
  // menampilkan error 404 ke user.
  if (activeId !== null && !sessions.some((s) => s.id === activeId)) {
    activeId = null;
    messages = [];
    activity = [];
    return;
  }

  // Setelah mount / reload, pesan sesi aktif belum dimuat: tanpa ini layar
  // tampak kosong ("mulai percakapan baru") padahal server punya pesannya.
  // `messages === []` di awal memastikan pemuatan pertama selalu dilakukan.
  const needsLoad = activeId !== null && (activeId !== previous || messages.length === 0);
  if (needsLoad && activeId !== null) {
    try {
      await loadSessionMessages(activeId);
    } catch {
      // Sesi hilang di antara daftar dan pembacaan: kembalikan ke keadaan kosong.
      activeId = null;
      messages = [];
      activity = [];
    }
  }
}

export async function startNewChat(): Promise<void> {
  const session = await apiPost<Record<string, never>, { id: string }>('/api/session', {});
  messages = [];
  activity = [];
  activeId = session.id;
  error = null;
  await refreshSessions();
}

export async function openSession(id: string): Promise<void> {
  // Set aktif lebih dulu supaya highlight sidebar tidak tertinggal di sesi lama.
  activeId = id;
  error = null;
  await apiPost<Record<string, never>, { activeId: string }>(`/api/session/activate?id=${id}`, {});
  await loadSessionMessages(id);
}

/** Hapus sesi. Bila yang dihapus sedang aktif, layar dikosongkan. */
/**
 * Pin/unpin sesi. Diteruskan ke hermes (`PATCH /api/sessions/{id}`), lalu
 * daftar disegarkan agar urutan sidebar mengikuti status terbaru.
 */
export async function pinSession(id: string, pinned: boolean): Promise<void> {
  await apiPost<{ pinned: boolean }, unknown>(`/api/session/pin?id=${encodeURIComponent(id)}`, {
    pinned,
  });
  await refreshSessions();
}

export async function deleteSession(id: string): Promise<void> {
  try {
    await apiDelete(`/api/session?id=${encodeURIComponent(id)}`);
    if (activeId === id) {
      activeId = null;
      messages = [];
      activity = [];
    }
    await refreshSessions();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal menghapus chat';
  }
}

export async function sendMessage(
  text: string,
  attachments: readonly ChatAttachment[] = [],
): Promise<void> {
  const value = text.trim();
  if ((value.length === 0 && attachments.length === 0) || busy) {
    return;
  }
  if (activeId === null) {
    await startNewChat();
  }
  // Tunggu server mengonfirmasi (`user-message`) atau menolak (`error`).
  // Dilempar ke pemanggil: composer memakainya untuk memutuskan apakah teks
  // boleh dikosongkan. Menelannya di sini membuat tulisan user hilang tanpa
  // penjelasan saat pengiriman gagal.
  const sesiDikirim = activeId;
  const konfirmasi = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      tungguKonfirmasi = null;
      reject(new Error('Server tidak mengonfirmasi pesan. Coba kirim lagi.'));
    }, BATAS_KONFIRMASI);
    tungguKonfirmasi = { sessionId: sesiDikirim ?? '', resolve, reject, timeout };
  });
  try {
    // Kirim sesi tujuan secara eksplisit: server tidak boleh menebak dari
    // penunjuk global, karena jendela lain bisa mengubahnya.
    sendCommand({
      type: 'send-chat',
      text: value,
      attachments: [...attachments],
      ...(sesiDikirim === null ? {} : { sessionId: sesiDikirim }),
    });
  } catch (cause) {
    selesaikanKonfirmasi(null, cause instanceof Error ? cause.message : 'gagal mengirim pesan');
  }
  await konfirmasi;
}

/**
 * Batalkan turn terakhir (`/undo`).
 *
 * Server memangkas pesan user terakhir beserta jawabannya dan menyimpannya
 * untuk `/redo`; UI memuat ulang pesan agar layar langsung sama dengan server.
 */
export async function undoLastTurn(): Promise<{ dibuang: number; sisa: number }> {
  if (busy) throw new Error('Tunggu balasan selesai dulu');
  if (activeId === null) throw new Error('Belum ada chat aktif');
  const hasil = await apiPost<Record<string, never>, { dibuang: number; sisa: number }>(
    `/api/session/undo?id=${encodeURIComponent(activeId)}`,
    {},
  );
  await loadSessionMessages(activeId);
  await refreshSessions();
  return hasil;
}

/** Kembalikan turn yang dibatalkan (`/redo`). */
export async function redoLastTurn(): Promise<{ dikembalikan: number; total: number }> {
  if (busy) throw new Error('Tunggu balasan selesai dulu');
  if (activeId === null) throw new Error('Belum ada chat aktif');
  const hasil = await apiPost<Record<string, never>, { dikembalikan: number; total: number }>(
    `/api/session/redo?id=${encodeURIComponent(activeId)}`,
    {},
  );
  await loadSessionMessages(activeId);
  await refreshSessions();
  return hasil;
}

/**
 * Jalankan `!perintah` di folder sesi (tanpa memanggil model).
 *
 * Hasilnya dikembalikan server sebagai pesan biasa; UI memuat ulang pesan agar
 * keluaran muncul di riwayat seperti di harness lain.
 */
export async function jalankanShell(perintah: string): Promise<{ keluaran: string; exitCode: number }> {
  if (activeId === null) throw new Error('Belum ada chat aktif');
  const hasil = await apiPost<{ perintah: string }, { keluaran: string; exitCode: number }>(
    '/api/shell',
    { perintah, session: activeId },
  );
  await loadSessionMessages(activeId);
  await refreshSessions();
  return hasil;
}

export function stopGeneration(): void {
  // Optimistic: lepaskan lock lokal segera. Server tetap mengirim `busy:false`,
  // tetapi bila server macet/stream menggantung, UI tidak terkunci.
  busy = false;
  try {
    sendCommand({ type: 'stop-generation' });
  } catch {
    // koneksi sudah putus: tidak ada yang perlu dihentikan
  }
}

/** Tutup banner error tanpa mengirim apa pun ke server. */
export function clearError(): void {
  error = null;
}

/** Kirim jawaban approval user ke server. */
export function respondApproval(runId: string, choice: ApprovalChoiceValue): void {
  // Dialog ditutup optimistis; server mengonfirmasi lewat `approval-resolved`.
  approval = null;
  try {
    sendCommand({ type: 'approval-response', runId, choice });
  } catch {
    error = 'Koneksi terputus; jawaban approval tidak terkirim.';
  }
}
