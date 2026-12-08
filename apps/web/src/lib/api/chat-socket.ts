/**
 * Klien WebSocket untuk chat streaming.
 *
 * Satu koneksi dipakai ulang; reconnect otomatis saat terputus. Konsumen
 * berlangganan lewat `onEvent` dan tidak perlu tahu detail koneksi.
 */
import type { WsClientCommand, WsServerEvent } from '@sentry-bot/shared-types';

type Listener = (event: WsServerEvent) => void;

let socket: WebSocket | null = null;
let listeners: Listener[] = [];
let retry = 0;

function url(): string {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${location.host}/ws`;
}

function connect(): void {
  if (socket !== null && socket.readyState <= WebSocket.OPEN) {
    return;
  }

  socket = new WebSocket(url());

  socket.addEventListener('message', (event) => {
    try {
      const parsed = JSON.parse(String(event.data)) as WsServerEvent;
      for (const listener of listeners) {
        listener(parsed);
      }
    } catch {
      // abaikan frame yang bukan JSON
    }
  });

  socket.addEventListener('open', () => {
    retry = 0;
  });

  socket.addEventListener('close', () => {
    socket = null;
    retry = Math.min(retry + 1, 6);
    setTimeout(connect, retry * 500);
  });
}

export function subscribeChat(listener: Listener): () => void {
  listeners = [...listeners, listener];
  connect();
  return () => {
    listeners = listeners.filter((item) => item !== listener);
  };
}

export function sendCommand(command: WsClientCommand): void {
  if (socket === null || socket.readyState !== WebSocket.OPEN) {
    // Koneksi belum siap: jangan buang perintah diam-diam. Beri tahu pemanggil
    // lewat error agar UI bisa memberi tahu user, bukan menunggu selamanya.
    throw new Error('Koneksi ke server belum siap. Coba lagi.');
  }
  socket.send(JSON.stringify(command));
}
