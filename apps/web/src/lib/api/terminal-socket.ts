/**
 * Klien WebSocket terminal.
 *
 * xterm.js dipasang di komponen; modul ini hanya mengurus transport:
 * init, input, resize, dan output mentah.
 */
type DataListener = (data: string) => void;

let socket: WebSocket | null = null;
let onData: DataListener | null = null;

function url(): string {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${location.host}/ws/terminal`;
}

export function openTerminal(cols: number, rows: number, listener: DataListener): void {
  closeTerminal();
  onData = listener;
  socket = new WebSocket(url());

  socket.addEventListener('open', () => {
    socket?.send(JSON.stringify({ type: 'init', cols, rows }));
  });

  socket.addEventListener('message', (event) => {
    try {
      const frame = JSON.parse(String(event.data)) as { type?: string; data?: string };
      if (frame.type === 'output' && typeof frame.data === 'string') {
        onData?.(frame.data);
      }
    } catch {
      // frame bukan JSON — abaikan
    }
  });
}

export function sendInput(data: string): void {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: 'input', data }));
  }
}

export function resizeTerminal(cols: number, rows: number): void {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: 'resize', cols, rows }));
  }
}

export function closeTerminal(): void {
  socket?.close();
  socket = null;
  onData = null;
}
