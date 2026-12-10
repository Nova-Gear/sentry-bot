/** Peran pengirim pesan. */
export type MessageRole = 'user' | 'assistant' | 'system';

/** Blok konten di dalam satu pesan. */
export type ContentBlock =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'code'; readonly language: string; readonly code: string }
  | { readonly type: 'image'; readonly dataUri: string; readonly alt: string }
  /**
   * Berkas lampiran yang benar-benar tersimpan di server.
   *
   * Dulu lampiran hanya dicatat sebagai teks "[lampiran: nama.pdf]", sehingga
   * nama berkas tidak bisa diklik dan file-nya tidak bisa dibuka dari chat.
   */
  | {
      readonly type: 'file';
      readonly path: string;
      readonly name: string;
      /** Ukuran byte bila diketahui. */
      readonly size?: number;
    };

/** Satu pesan di dalam chat. */
export interface ChatMessage {
  readonly id: string;
  readonly role: MessageRole;
  readonly blocks: readonly ContentBlock[];
  readonly createdAt: number;
  /** Pemakaian token turn ini (assistant), untuk menghitung sisa konteks. */
  readonly tokensUsed?: number;
  /**
   * Proses berpikir model (reasoning), bila penyedia/mesin mengirimkannya.
   * Saat ini hermes tidak meneruskan `reasoning_content`, jadi biasanya kosong.
   */
  readonly reasoning?: string;
}

/** Item di panel activity (tool call, file touch, terminal). */
export type ActivityKind = 'tool' | 'file' | 'terminal' | 'task';

export interface ActivityItem {
  readonly id: string;
  readonly kind: ActivityKind;
  readonly title: string;
  readonly detail: string | null;
  readonly status: 'running' | 'ok' | 'error';
  readonly at: number;
}

/** Baris terminal yang dihasilkan user/agent. */
export interface TerminalEntry {
  readonly id: string;
  readonly command: string;
  readonly output: string;
  readonly at: number;
}

/** Metadata satu sesi chat tanpa isi pesannya. */
export interface SessionSummary {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly messageCount: number;
  /** Folder kerja sesi; dipakai UI untuk mengelompokkan chat per proyek. */
  readonly workdir?: string;
  /**
   * Cermin status pin dari hermes (`pinned`).
   *
   * Sumber kebenaran tetap `PATCH /api/sessions/{id}` milik hermes; nilai ini
   * hanya supaya sidebar bisa menampilkannya tanpa menunggu gateway.
   */
  readonly pinned?: boolean;
  /**
   * Model yang dipakai sesi ini, dari hermes (`GET /api/sessions`).
   *
   * Bukan sumber kebenaran baru: hermes yang menyimpannya; nilai ini hanya
   * untuk lapis kedua baris sesi (LAYOUT.md §2).
   */
  readonly model?: string;
  /** Jumlah tool call, dari hermes. */
  readonly toolCount?: number;
}

/** Sesi chat lengkap. */
export interface SessionDetail {
  readonly id: string;
  readonly title: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly messages: readonly ChatMessage[];
  readonly activity: readonly ActivityItem[];
  readonly terminal: readonly TerminalEntry[];
  /** id sesi di sisi hermes, untuk melanjutkan konteks antar turn. */
  readonly hermesSessionId?: string;
  /** Folder kerja sesi ini (opsional; default dari config). */
  readonly workdir?: string;
  /** Cermin `pinned` dari hermes (sumber kebenaran tetap hermes). */
  readonly pinned?: boolean;
  /**
   * Persona aktif untuk sesi ini (opsional).
   *
   * Hanya penanda tampilan; isi SOUL sebenarnya milik hermes
   * (`~/.hermes/SOUL.md`). Agent kustom, skill, dan plugin per-sesi tidak lagi
   * disimpan: semuanya dikelola hermes.
   */
  readonly personaId?: string;
  /** Todo terakhir yang disusun agent (tool `todo_list`). */
  readonly todos?: readonly TodoItemSummary[];
  /**
   * Riwayat pembatalan (`/undo`). Setiap entri menyimpan pesan yang dibuang
   * sehingga `/redo` dapat mengembalikannya. Bersifat LIFO.
   */
  readonly undoStack?: readonly UndoEntry[];
}

/** Satu item todo yang ditampilkan di panel. */
export interface TodoItemSummary {
  readonly id: string;
  readonly content: string;
  readonly status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  readonly parent?: string;
}

/** Satu langkah pembatalan: pesan yang dibuang dari percakapan. */
export interface UndoEntry {
  /** Pesan yang dihapus (user + jawaban setelahnya). */
  readonly messages: readonly ChatMessage[];
  /** Aktivitas tool yang ikut dibatalkan. */
  readonly activity: readonly ActivityItem[];
  readonly at: number;
}
