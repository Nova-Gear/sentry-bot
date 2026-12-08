/**
 * Kumpulan klien WebSocket yang sedang terhubung.
 *
 * Dipisah dari logika chat supaya broadcast bisa diuji dan tidak tersebar.
 * Satu klien gagal mengirim tidak boleh menjatuhkan klien lain.
 */

import type { WsServerEvent } from '@sentry-bot/shared-types';

type SocketTag = 'chat' | 'terminal';

import type { ServerWebSocket } from 'bun';

type Socket = ServerWebSocket<SocketTag>;

const clients = new Set<Socket>();

export function addClient(socket: Socket): void {
  clients.add(socket);
}

export function removeClient(socket: Socket): void {
  clients.delete(socket);
}

export function broadcast(event: WsServerEvent): void {
  const payload = JSON.stringify(event);
  for (const socket of clients) {
    try {
      socket.send(payload);
    } catch {
      clients.delete(socket);
    }
  }
}

export function clientCount(): number {
  return clients.size;
}
