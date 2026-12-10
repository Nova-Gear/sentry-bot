/**
 * Penyimpanan sesi chat.
 *
 * Satu sesi = satu file JSON. Daftar sesi dibaca dari direktori, diurutkan
 * berdasarkan waktu update. Penulisan memakai `writeJson` yang atomik.
 */
import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

import type {
  ActivityItem,
  ChatMessage,
  SessionDetail,
  SessionSummary,
  TerminalEntry,
  UndoEntry,
} from '@sentry-bot/shared-types';

import { dataDir } from '../platform.ts';
import { loadConfig } from './config-store.ts';
import { ensureDir, readJson, writeJson } from './json-file.ts';

export function sessionsDir(): string {
  return join(dataDir(), 'sessions');
}

function sessionFile(id: string): string {
  return join(sessionsDir(), `${id}.json`);
}

/** Buat sesi baru dengan id unik. */
export function createSession(title = 'Chat baru'): SessionDetail {
  ensureDir(sessionsDir());
  const now = Date.now();
  // Chat baru mewarisi persona default dari config, sehingga persona tidak
  // "hilang" setiap kali user membuat chat atau berpindah folder proyek.
  const bawaan = loadConfig().defaultPersonaId;
  const session: SessionDetail = {
    id: crypto.randomUUID(),
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
    activity: [],
    terminal: [],
    ...(bawaan !== null && bawaan.length > 0 ? { personaId: bawaan } : {}),
  };
  writeJson(sessionFile(session.id), session);
  return session;
}

export function getSession(id: string): SessionDetail | null {
  return readJson<SessionDetail>(sessionFile(id));
}

export function saveSession(session: SessionDetail): void {
  writeJson(sessionFile(session.id), session);
}

export function listSessions(): readonly SessionSummary[] {
  ensureDir(sessionsDir());
  const summaries: SessionSummary[] = [];

  for (const entry of readdirSync(sessionsDir())) {
    if (!entry.endsWith('.json')) {
      continue;
    }
    const path = join(sessionsDir(), entry);
    const detail = readJson<SessionDetail>(path);
    if (detail === null) {
      continue;
    }
    summaries.push({
      id: detail.id,
      title: detail.title,
      updatedAt: detail.updatedAt,
      messageCount: detail.messages.length,
      ...(detail.workdir !== undefined && detail.workdir.length > 0
        ? { workdir: detail.workdir }
        : {}),
      ...(detail.pinned === true ? { pinned: true } : {}),
    });
  }

  return summaries.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function deleteSession(id: string): boolean {
  const path = sessionFile(id);
  try {
    statSync(path);
  } catch {
    return false;
  }
  // Hapus file sungguhan. Sebelumnya `writeJson(path, null)` hanya menimpa isi
  // dengan `null`: file tetap ada sebagai sampah dan data sesi hilang permanen.
  unlinkSync(path);
  return true;
}

/** Tambah pesan dan perbarui timestamp sesi. */
export function appendMessage(
  id: string,
  message: ChatMessage,
  titleFromFirstMessage = true,
): SessionDetail {
  const session = getSession(id);
  if (session === null) {
    throw new Error(`Sesi ${id} tidak ditemukan`);
  }

  const isFirst = session.messages.length === 0;
  const next: SessionDetail = {
    ...session,
    messages: [...session.messages, message],
    updatedAt: Date.now(),
    title:
      isFirst && titleFromFirstMessage
        ? message.blocks
            .map((block) => (block.type === 'text' ? block.text : ''))
            .join(' ')
            .slice(0, 60) || session.title
        : session.title,
  };
  saveSession(next);
  return next;
}

/** Ganti isi blok teks pesan terakhir (dipakai saat streaming selesai). */
export function replaceMessageText(id: string, messageId: string, text: string): void {
  const session = getSession(id);
  if (session === null) {
    return;
  }
  const messages = session.messages.map((message) =>
    message.id === messageId ? { ...message, blocks: [{ type: 'text' as const, text }] } : message,
  );
  saveSession({ ...session, messages, updatedAt: Date.now() });
}

export function addActivity(id: string, item: ActivityItem): void {
  const session = getSession(id);
  if (session === null) {
    return;
  }
  saveSession({ ...session, activity: [...session.activity, item], updatedAt: Date.now() });
}

export function addTerminalEntry(id: string, entry: TerminalEntry): void {
  const session = getSession(id);
  if (session === null) {
    return;
  }
  saveSession({ ...session, terminal: [...session.terminal, entry], updatedAt: Date.now() });
}

/**
 * Batalkan turn terakhir (`/undo`).
 *
 * Membuang pesan user terakhir beserta semua pesan assistant sesudahnya, lalu
 * menyimpannya ke `undoStack` agar `/redo` bisa mengembalikannya. Juga mereset
 * `hermesSessionId` karena konteks model harus dimulai dari titik yang tersisa.
 */
export function undoLastTurn(id: string): { dibuang: number; sisa: number } {
  const session = getSession(id);
  if (session === null) {
    throw new Error(`Sesi ${id} tidak ditemukan`);
  }

  // Cari pesan user terakhir.
  let idx = -1;
  for (let i = session.messages.length - 1; i >= 0; i -= 1) {
    if (session.messages[i]?.role === 'user') {
      idx = i;
      break;
    }
  }
  if (idx < 0) {
    throw new Error('Tidak ada percakapan untuk dibatalkan');
  }

  const dibuangMsgs = session.messages.slice(idx);
  const sebelum = session.messages.length;
  const entry: UndoEntry = {
    messages: dibuangMsgs,
    activity: session.activity.slice(-dibuangMsgs.length),
    at: Date.now(),
  };

  const stack = [...(session.undoStack ?? []), entry].slice(-20);
  const sisa = session.messages.slice(0, idx);

  // `hermesSessionId` dikosongkan: konteks berikutnya harus dibangun ulang dari
  // riwayat yang tersisa, bukan melanjutkan sesi model yang sudah dibatalkan.
  const { hermesSessionId: _abaikan, ...tanpaHermes } = session;
  saveSession({
    ...tanpaHermes,
    messages: sisa,
    activity: session.activity.slice(0, Math.max(0, session.activity.length - entry.activity.length)),
    undoStack: stack,
    updatedAt: Date.now(),
  });

  return { dibuang: sebelum - sisa.length, sisa: sisa.length };
}

/** Kembalikan turn yang terakhir dibatalkan (`/redo`). */
export function redoLastTurn(id: string): { dikembalikan: number; total: number } {
  const session = getSession(id);
  if (session === null) {
    throw new Error(`Sesi ${id} tidak ditemukan`);
  }
  const stack = session.undoStack ?? [];
  const entry = stack[stack.length - 1];
  if (entry === undefined) {
    throw new Error('Tidak ada yang bisa dikembalikan');
  }

  const messages = [...session.messages, ...entry.messages];
  const { hermesSessionId: _abaikan, ...tanpaHermes } = session;
  saveSession({
    ...tanpaHermes,
    messages,
    activity: [...session.activity, ...entry.activity],
    undoStack: stack.slice(0, -1),
    updatedAt: Date.now(),
  });
  return { dikembalikan: entry.messages.length, total: messages.length };
}
