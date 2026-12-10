/**
 * Handler socket `/ws` — hanya menerjemahkan frame jadi aksi dispatcher.
 * Semua logika chat tinggal di `chat-dispatcher.ts`.
 */
import type { ChatAttachment, WsClientCommand } from '@sentry-bot/shared-types';
import type { ServerWebSocket } from 'bun';

import { getActiveSessionId } from '../store/active-session.ts';
import { handleApproval, handleSendChat, isBusy, stopGeneration } from './chat-dispatcher.ts';
import { addClient, broadcast, removeClient } from './hub.ts';

type SocketTag = 'chat' | 'terminal';

function isClientCommand(value: unknown): value is WsClientCommand {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const type = (value as { type?: unknown }).type;
  return type === 'send-chat' || type === 'stop-generation' || type === 'approval-response';
}

/** Validasi lampiran dari klien: hanya path absolut, nama, dan jenis. */
function readAttachments(value: unknown): readonly ChatAttachment[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: ChatAttachment[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const candidate = item as { path?: unknown; name?: unknown; kind?: unknown };
    if (
      typeof candidate.path === 'string' &&
      typeof candidate.name === 'string' &&
      (candidate.kind === 'image' || candidate.kind === 'text')
    ) {
      result.push({ path: candidate.path, name: candidate.name, kind: candidate.kind });
    }
  }
  return result;
}

export function onOpen(socket: ServerWebSocket<SocketTag>): void {
  addClient(socket);
  socket.send(JSON.stringify({ type: 'ready', busy: isBusy(), sessionId: getActiveSessionId() }));
}

export function onClose(socket: ServerWebSocket<SocketTag>): void {
  removeClient(socket);
}

export function onMessage(_socket: ServerWebSocket<SocketTag>, raw: string | Buffer): void {
  const text = typeof raw === 'string' ? raw : raw.toString('utf-8');

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    broadcast({ type: 'error', sessionId: null, message: 'Payload WebSocket bukan JSON valid' });
    return;
  }

  if (!isClientCommand(parsed)) {
    broadcast({ type: 'error', sessionId: null, message: 'Command WebSocket tidak dikenal' });
    return;
  }

  if (parsed.type === 'approval-response') {
    void handleApproval(parsed.runId, parsed.choice);
    return;
  }

  if (parsed.type === 'stop-generation') {
    stopGeneration();
    return;
  }

  // Sesi tujuan berasal dari PESAN, bukan dari penunjuk global. Dengan penunjuk
  // global, dua jendela aplikasi saling menimpa: pesan user masuk ke chat yang
  // sedang dibuka jendela lain. Fallback ke penunjuk global hanya untuk klien
  // lama.
  const tujuan =
    typeof parsed.sessionId === 'string' && parsed.sessionId.length > 0
      ? parsed.sessionId
      : getActiveSessionId();
  void handleSendChat(parsed.text, tujuan, readAttachments(parsed.attachments));
}
