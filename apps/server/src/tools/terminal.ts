/**
 * Terminal PTY interaktif memakai `Bun.Terminal` (pseudo-terminal asli).
 *
 * Kenapa bukan `node-pty` atau trik `script`:
 *  - `node-pty` adalah native module yang tidak bisa dibundel `bun --compile`
 *    tanpa build per platform.
 *  - `script` gagal di atas pipe (`tcgetattr/ioctl: Operation not supported`).
 *  - `Bun.Terminal` memberi PTY nyata di POSIX dan ConPTY di Windows, sehingga
 *    program ber-TTY (vim, top, prompt interaktif) berjalan normal.
 */
import { interactiveShell } from '../platform.ts';

export interface TerminalHandle {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}

export interface TerminalOptions {
  readonly cwd: string;
  readonly onData: (chunk: string) => void;
  readonly onExit: (code: number | null) => void;
  readonly cols?: number;
  readonly rows?: number;
}

/** Bentuk minimal `Bun.Terminal` yang kita pakai. */
interface BunTerminal {
  write(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  close(): void;
}

type TerminalCtor = new (options: {
  cols: number;
  rows: number;
  data?: (terminal: unknown, data: Uint8Array) => void;
}) => BunTerminal;

/**
 * Buang deretan `%` yang menjadi penanda akhir baris zsh (PROMPT_EOL_MARK).
 *
 * Hanya memotong run `%` dengan panjang ≥ 3 yang diapit awal baris/spasi,
 * jadi `%` sungguhan dari perintah (mis. `50%`, `date +%Y`) tetap utuh.
 */
function makePercentNoiseFilter(onData: (chunk: string) => void): (chunk: string) => void {
  // `%` run bisa terpotong di antara dua chunk, jadi sisa di akhir buffer
  // ditahan sebentar untuk disambung ke chunk berikutnya.
  let carry = '';
  return (chunk: string): void => {
    let text = carry + chunk;
    carry = '';
    const tail = /%+$/.exec(text);
    if (tail !== null) {
      carry = tail[0];
      text = text.slice(0, -carry.length);
    }
    const cleaned = text.replace(/(^|[\s;])(%{3,})(?=$|[\s])/g, '$1');
    if (cleaned.length > 0) {
      onData(cleaned);
    }
  };
}

function terminalConstructor(): TerminalCtor | null {
  const candidate = (Bun as unknown as { Terminal?: TerminalCtor }).Terminal;
  return candidate ?? null;
}

export function startTerminal(options: TerminalOptions): TerminalHandle {
  const Terminal = terminalConstructor();
  const cols = options.cols ?? 80;
  const rows = options.rows ?? 24;

  if (Terminal === null) {
    throw new Error('Bun.Terminal tidak tersedia pada runtime ini');
  }

  const shell = interactiveShell();
  const decoder = new TextDecoder();

  const terminal = new Terminal({
    cols,
    rows,
    data: (_terminal, bytes) => options.onData(decoder.decode(bytes, { stream: true })),
  });

  const command = [shell.shell, ...shell.args];
  const proc = Bun.spawn(command, {
    cwd: options.cwd,
    terminal: terminal as never,
    env: {
      ...process.env,
      TERM: 'xterm-256color',
      // Shell membaca COLUMNS/LINES saat start. Tanpa ini zsh menggambar prompt
      // untuk lebar default, lalu menutupnya dengan 30 spasi saat resize ke
      // lebar asli — itulah deretan karakter kosong di awal sesi.
      COLUMNS: String(cols),
      LINES: String(rows),
      // zsh menampilkan "finishing prompt" saat lebar berubah; prompt final
      // tetap normal. `PROMPT_EOL_MARK` diisi spasi agar penanda tak terlihat.
      PROMPT_EOL_MARK: ' ',
      ZLE_RPROMPT_INDENT: '0',
    },
  });

  void proc.exited.then((code) => {
    try {
      terminal.close();
    } catch {
      // sudah tertutup
    }
    options.onExit(code);
  });

  return {
    write(data: string) {
      terminal.write(data);
    },
    resize(nextCols: number, nextRows: number) {
      try {
        terminal.resize(nextCols, nextRows);
      } catch {
        // ukuran tidak valid / terminal sudah tutup
      }
    },
    kill() {
      try {
        proc.kill();
      } catch {
        // proses sudah berhenti
      }
    },
  };
}
