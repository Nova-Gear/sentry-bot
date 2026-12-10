/**
 * Pesan yang mengalir lewat WebSocket `/ws`.
 * Semua tipe didiskriminasi oleh field `type` agar parsing aman.
 */

export interface WsReadyEvent {
  readonly type: 'ready';
  readonly busy: boolean;
  readonly sessionId: string | null;
}

export interface WsUserMessageEvent {
  readonly type: 'user-message';
  readonly sessionId: string;
  readonly messageId: string;
  readonly text: string;
}

export interface WsAssistantStartEvent {
  readonly type: 'assistant-start';
  readonly sessionId: string;
  readonly messageId: string;
}

export interface WsAssistantDeltaEvent {
  readonly type: 'assistant-delta';
  readonly sessionId: string;
  readonly messageId: string;
  readonly delta: string;
}

export interface WsAssistantDoneEvent {
  readonly type: 'assistant-done';
  readonly sessionId: string;
  readonly messageId: string;
  readonly tokensUsed: number;
}

export interface WsActivityEvent {
  readonly type: 'activity';
  readonly sessionId: string;
  readonly item: import('./session.ts').ActivityItem;
}

/** Agent menunggu izin user sebelum menjalankan sebuah tool. */
export interface WsApprovalRequestEvent {
  readonly type: 'approval-request';
  readonly sessionId: string;
  readonly runId: string;
  readonly tool: string;
  readonly reason: string;
  readonly choices: readonly ApprovalChoiceValue[];
}

export type ApprovalChoiceValue = 'once' | 'session' | 'always' | 'deny';

/** Permintaan approval sudah dijawab (oleh siapa pun), untuk sinkron UI. */
export interface WsApprovalResolvedEvent {
  readonly type: 'approval-resolved';
  readonly sessionId: string;
  readonly runId: string;
  readonly choice: ApprovalChoiceValue;
}

export interface WsErrorEvent {
  readonly type: 'error';
  readonly sessionId: string | null;
  readonly message: string;
}

export interface WsBusyEvent {
  readonly type: 'busy';
  readonly busy: boolean;
}

export type WsServerEvent =
  | WsReadyEvent
  | WsUserMessageEvent
  | WsAssistantStartEvent
  | WsAssistantDeltaEvent
  | WsAssistantDoneEvent
  | WsActivityEvent
  | WsApprovalRequestEvent
  | WsApprovalResolvedEvent
  | WsErrorEvent
  | WsBusyEvent;

/** Lampiran yang dikirim bersama sebuah pesan. */
export interface ChatAttachment {
  /** Path file hasil upload (dari `/api/upload`). */
  readonly path: string;
  /** Nama asli file, untuk ditampilkan. */
  readonly name: string;
  readonly kind: 'image' | 'text';
}

/** Pesan yang dikirim klien ke server lewat WebSocket. */
export interface WsSendChatRequest {
  readonly type: 'send-chat';
  readonly text: string;
  readonly attachments: readonly ChatAttachment[];
  /**
   * Sesi tujuan pesan ini.
   *
   * Wajib diisi klien. Sebelumnya server memakai satu "sesi aktif" global,
   * sehingga bila ada lebih dari satu klien (dua jendela aplikasi), pesan dari
   * satu klien masuk ke chat yang sedang dibuka klien lain.
   */
  readonly sessionId?: string;
}

export interface WsStopGenerationRequest {
  readonly type: 'stop-generation';
}

/** Jawaban user atas permintaan approval tool. */
export interface WsApprovalResponse {
  readonly type: 'approval-response';
  readonly runId: string;
  readonly choice: ApprovalChoiceValue;
}

export type WsClientCommand = WsSendChatRequest | WsStopGenerationRequest | WsApprovalResponse;
