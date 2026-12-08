/**
 * Manajemen sesi terminal per koneksi WebSocket.
 *
 * Satu koneksi `/ws/terminal` = satu terminal. Saat soket ditutup, proses
 * ikut dimatikan supaya tidak ada shell yatim.
 */
import type { ServerWebSocket } from 'bun';

type SocketTag = 'chat' | 'terminal';

import { startTerminal, type TerminalHandle } from '../tools/terminal.ts';

interface TerminalState {
  readonly handle: TerminalHandle;
}

/** Dipisah per soket agar dua tab tidak berbagi shell. */
const sessions = new Map<ServerWebSocket<SocketTag>, TerminalState>();

function outputFrame(data: string): string {
  return JSON.stringify({ type: 'output', data });
}

export function openTerminal(
  socket: ServerWebSocket<SocketTag>,
  options: { cwd: string; cols: number; rows: number },
): void {
  const existing = sessions.get(socket);
  if (existing !== undefined) {
    existing.handle.kill();
    sessions.delete(socket);
  }

  const handle = startTerminal({
    cwd: options.cwd,
    cols: options.cols,
    rows: options.rows,
    onData: (chunk) => {
      try {
        socket.send(outputFrame(chunk));
      } catch {
        // soket sudah tertutup
      }
    },
    onExit: (code) => {
      try {
        socket.send(JSON.stringify({ type: 'exit', code }));
      } catch {
        // abaikan
      }
      sessions.delete(socket);
    },
  });

  sessions.set(socket, { handle });

  // Terapkan ukuran awal setelah PTY hidup, lalu beri tahu klien bahwa
  // terminal benar-benar siap menulis (bukan hanya soket terbuka).
  setTimeout(() => {
    handle.resize(options.cols, options.rows);
    try {
      socket.send(JSON.stringify({ type: 'ready', shell: true }));
    } catch {
      // soket sudah tertutup
    }
  }, 150);
}

/** Terima input mentah dari xterm.js. */
export function writeTerminal(socket: ServerWebSocket<SocketTag>, data: string): void {
  sessions.get(socket)?.handle.write(data);
}

export function resizeTerminal(
  socket: ServerWebSocket<SocketTag>,
  cols: number,
  rows: number,
): void {
  sessions.get(socket)?.handle.resize(cols, rows);
}

export function closeTerminal(socket: ServerWebSocket<SocketTag>): void {
  const state = sessions.get(socket);
  if (state === undefined) {
    return;
  }
  state.handle.kill();
  sessions.delete(socket);
}

export function activeTerminals(): number {
  return sessions.size;
}
