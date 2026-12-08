/**
 * Handler socket `/ws/terminal`.
 *
 * Protokol klien:
 *   { type: 'init',  cols, rows, cwd? }  → buka terminal
 *   { type: 'input', data }              → kirim ketikan
 *   { type: 'resize', cols, rows }       → sesuaikan ukuran
 *
 * Protokol server:
 *   { type: 'ready' }                    → terminal siap
 *   { type: 'output', data }             → byte mentah untuk xterm.js
 *   { type: 'exit', code }               → shell berhenti
 */
import type { ServerWebSocket } from 'bun';

type SocketTag = 'chat' | 'terminal';

import { getActiveSessionId } from '../store/active-session.ts';
import { workdirFor } from '../store/workdir-store.ts';
import { closeTerminal, openTerminal, resizeTerminal, writeTerminal } from './terminal-socket.ts';

interface ClientFrame {
  readonly type?: string;
  readonly data?: unknown;
  readonly cols?: unknown;
  readonly rows?: unknown;
  readonly cwd?: unknown;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function onTerminalOpen(socket: ServerWebSocket<SocketTag>): void {
  socket.send(JSON.stringify({ type: 'hello' }));
}

export function onTerminalClose(socket: ServerWebSocket<SocketTag>): void {
  closeTerminal(socket);
}

export function onTerminalMessage(socket: ServerWebSocket<SocketTag>, raw: string | Buffer): void {
  const text = typeof raw === 'string' ? raw : raw.toString('utf-8');

  let frame: ClientFrame;
  try {
    frame = JSON.parse(text) as ClientFrame;
  } catch {
    return;
  }

  switch (frame.type) {
    case 'init': {
      const cwd = typeof frame.cwd === 'string' ? frame.cwd : workdirFor(getActiveSessionId());
      openTerminal(socket, {
        cwd,
        cols: asNumber(frame.cols, 80),
        rows: asNumber(frame.rows, 24),
      });
      return;
    }
    case 'input':
      if (typeof frame.data === 'string') {
        writeTerminal(socket, frame.data);
      }
      return;
    case 'resize':
      resizeTerminal(socket, asNumber(frame.cols, 80), asNumber(frame.rows, 24));
      return;
    default:
      return;
  }
}
