/**
 * Klien run agent berbasis `/v1/runs` + SSE `/v1/runs/{id}/events`.
 *
 * Kenapa `/v1/runs` dan bukan `/v1/responses`:
 *  - satu-satunya endpoint yang mendukung **approval tool**
 *    (`approval.request` → `POST /v1/runs/{id}/approval`)
 *  - tetap memberi streaming (`message.delta`), aktivitas tool, dan
 *    dukungan `previous_response_id`
 *  - bisa dihentikan lewat `POST /v1/runs/{id}/stop`
 *
 * Kontrak diambil dari `gateway/platforms/api_server.py`.
 */
import { gatewayBaseUrl } from './gateway-process.ts';
import { buildPromptParts, type PromptPartInput } from './prompt-parts.ts';

export interface RunRequest {
  readonly port: number;
  readonly apiKey: string;
  readonly model: string;
  readonly previousResponseId: string | null;
  readonly text: string;
  readonly attachments?: readonly PromptPartInput[];
  /** System prompt ephemeral untuk run ini (persona). */
  readonly instructions?: string;
}

export type ApprovalChoice = 'once' | 'session' | 'always' | 'deny';

export type RunEvent =
  | { readonly kind: 'text'; readonly delta: string }
  | {
      readonly kind: 'tool-start';
      readonly id: string;
      readonly name: string;
      readonly args: string;
    }
  | { readonly kind: 'tool-end'; readonly id: string; readonly output: string }
  | {
      readonly kind: 'approval';
      readonly runId: string;
      readonly tool: string;
      readonly reason: string;
      readonly choices: readonly ApprovalChoice[];
    }
  | { readonly kind: 'reasoning'; readonly text: string }
  /** Teks final dari `assistant.completed` (menyelamatkan run tanpa delta). */
  | { readonly kind: 'completed'; readonly text: string }
  /** Kegagalan run yang dilaporkan gateway (mis. provider 403/402/5xx). */
  | { readonly kind: 'error'; readonly message: string };

export interface RunResult {
  readonly responseId: string | null;
  readonly text: string;
  readonly tools: number;
}

interface RunEventPayload {
  readonly event?: string;
  readonly delta?: string;
  readonly output?: string;
  readonly text?: string;
  /** Payload event `error` dari gateway. */
  readonly message?: string;
  /** Teks final `assistant.completed`. */
  readonly content?: string;
  readonly tool?: string;
  readonly tool_call_id?: string;
  readonly error?: string | boolean;
  readonly duration?: number;
  readonly run_id?: string;
  readonly preview?: string;
  /** Approval: deskripsi risiko yang disusun hermes. */
  readonly description?: string;
  /** Perintah konkret yang memicu approval. */
  readonly command?: string;
  readonly pattern_key?: string;
  readonly choices?: readonly ApprovalChoice[];
  readonly usage?: { readonly total_tokens?: number };
}

const DEFAULT_CHOICES: readonly ApprovalChoice[] = ['once', 'session', 'always', 'deny'];

/** Susun alasan approval dari field yang benar-benar dikirim hermes. */
function approvalReason(payload: RunEventPayload): string {
  const command = typeof payload.command === 'string' ? payload.command.trim() : '';
  const description = typeof payload.description === 'string' ? payload.description.trim() : '';
  if (command.length > 0 && description.length > 0) {
    return `${description}\n\n$ ${command}`;
  }
  if (command.length > 0) {
    return `$ ${command}`;
  }
  if (description.length > 0) {
    return description;
  }
  return 'agent meminta izin menjalankan perintah';
}

function headers(apiKey: string, json: boolean): Record<string, string> {
  const result: Record<string, string> = {
    Accept: json ? 'application/json' : 'text/event-stream',
  };
  if (json) {
    result['Content-Type'] = 'application/json';
  }
  if (apiKey.length > 0) {
    result['Authorization'] = `Bearer ${apiKey}`;
  }
  return result;
}

function buildInput(request: RunRequest): unknown {
  const attachments = request.attachments ?? [];
  if (attachments.length === 0) {
    return request.text;
  }
  return [{ role: 'user', content: buildPromptParts(request.text, [...attachments]) }];
}

/** Mulai run; mengembalikan id run dari gateway. */
export async function startRun(request: RunRequest, signal?: AbortSignal): Promise<string> {
  const body: Record<string, unknown> = {
    model: request.model,
    input: buildInput(request),
  };
  if (request.previousResponseId !== null) {
    body['previous_response_id'] = request.previousResponseId;
  }
  // `/v1/runs` membaca `instructions` sebagai system prompt ephemeral.
  if (request.instructions !== undefined && request.instructions.length > 0) {
    body['instructions'] = request.instructions;
  }

  const response = await fetch(`${gatewayBaseUrl(request.port)}/v1/runs`, {
    method: 'POST',
    headers: headers(request.apiKey, true),
    body: JSON.stringify(body),
    ...(signal === undefined ? {} : { signal }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`gateway ${response.status}: ${detail.slice(0, 400)}`);
  }

  const payload = (await response.json()) as { run_id?: string };
  if (typeof payload.run_id !== 'string') {
    throw new Error('gateway tidak mengembalikan run_id');
  }
  return payload.run_id;
}

/** Alirkan event SSE untuk run tertentu sampai stream ditutup server. */
export async function streamRunEvents(
  options: { port: number; apiKey: string; runId: string },
  onEvent: (event: RunEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  // Watchdog: bila tak ada byte sama sekali selama IDLE_TIMEOUT_MS, anggap
  // stream mati. Tanpa ini `reader.read()` bisa menggantung selamanya dan
  // lock `busy` di UI tidak pernah dilepas.
  const IDLE_TIMEOUT_MS = 180_000;
  const idle = new AbortController();
  let idleTimer = setTimeout(() => idle.abort(), IDLE_TIMEOUT_MS);
  const signalToUse = signal === undefined ? idle.signal : AbortSignal.any([signal, idle.signal]);

  const response = await fetch(
    `${gatewayBaseUrl(options.port)}/v1/runs/${encodeURIComponent(options.runId)}/events`,
    {
      headers: headers(options.apiKey, false),
      signal: signalToUse,
    },
  );

  if (!response.ok) {
    clearTimeout(idleTimer);
    throw new Error(`gateway ${response.status}: gagal berlangganan event run`);
  }

  const reader = response.body?.getReader();
  if (reader === undefined) {
    clearTimeout(idleTimer);
    throw new Error('gateway tidak mengirim body streaming');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => idle.abort(), IDLE_TIMEOUT_MS);
      buffer += decoder.decode(value, { stream: true });
      buffer = drainSse(buffer, options.runId, onEvent);
    }
  } finally {
    clearTimeout(idleTimer);
  }
}

/** Pisahkan buffer per event SSE (`data: {...}`), kembalikan sisa buffer. */
function drainSse(buffer: string, runId: string, onEvent: (event: RunEvent) => void): string {
  let rest = buffer;
  let index = rest.indexOf('\n');

  while (index !== -1) {
    const line = rest.slice(0, index).trim();
    rest = rest.slice(index + 1);
    index = rest.indexOf('\n');
    handleSseLine(line, runId, onEvent);
  }

  return rest;
}

/** Proses satu baris SSE; baris non-data dan JSON rusak diabaikan. */
function handleSseLine(line: string, runId: string, onEvent: (event: RunEvent) => void): void {
  if (!line.startsWith('data:')) {
    return;
  }
  const payload = line.slice('data:'.length).trim();
  if (payload.length === 0) {
    return;
  }
  try {
    dispatch(JSON.parse(payload) as RunEventPayload, runId, onEvent);
  } catch {
    // payload bukan JSON valid — lanjutkan stream
  }
}

/** Ambil id tool dari payload; `tool_call_id` lebih akurat bila ada. */
function toolId(payload: RunEventPayload): string {
  return payload.tool_call_id ?? payload.tool ?? 'tool';
}

function textEvent(payload: RunEventPayload): RunEvent | null {
  return typeof payload.delta === 'string' && payload.delta.length > 0
    ? { kind: 'text', delta: payload.delta }
    : null;
}

function reasoningEvent(payload: RunEventPayload): RunEvent | null {
  return typeof payload.text === 'string' && payload.text.length > 0
    ? { kind: 'reasoning', text: payload.text }
    : null;
}

function toolStartEvent(payload: RunEventPayload): RunEvent {
  return {
    kind: 'tool-start',
    // Tanpa `tool_call_id`, id unik per event membuat start/end tetap
    // bisa dipasangkan lewat nama tool.
    id: payload.tool_call_id ?? `${payload.tool ?? 'tool'}-${Date.now()}`,
    name: payload.tool ?? 'tool',
    args: typeof payload.preview === 'string' ? payload.preview : '',
  };
}

function toolEndEvent(payload: RunEventPayload): RunEvent {
  return {
    kind: 'tool-end',
    id: toolId(payload),
    output: payload.error === true ? 'tool gagal' : 'selesai',
  };
}

function approvalEvent(payload: RunEventPayload, runId: string): RunEvent {
  return {
    kind: 'approval',
    runId: payload.run_id ?? runId,
    // Event approval hermes membawa `command` + `description`; tidak ada
    // `tool` karena approval terjadi di level perintah shell.
    tool: typeof payload.tool === 'string' ? payload.tool : 'terminal',
    reason: approvalReason(payload),
    choices: payload.choices ?? DEFAULT_CHOICES,
  };
}

function errorEvent(payload: RunEventPayload): RunEvent | null {
  const message =
    typeof payload.message === 'string' && payload.message.length > 0
      ? payload.message
      : typeof payload.error === 'string' && payload.error.length > 0
        ? payload.error
        : 'run gagal tanpa pesan dari gateway';
  return { kind: 'error', message };
}

/**
 * `assistant.completed` membawa teks final di `content`. Untuk run yang gagal,
 * Hermes mengisi `content` dengan pesan kegagalan provider (mis. 403/402).
 * Memetakan event ini mencegah jawaban hilang saat delta tidak pernah dikirim.
 */
function completedEvent(payload: RunEventPayload): RunEvent | null {
  const content =
    typeof payload.content === 'string'
      ? payload.content
      : typeof payload.text === 'string'
        ? payload.text
        : '';
  if (content.trim().length === 0) {
    return null;
  }
  return { kind: 'completed', text: content };
}

/** `run.failed` adalah sinyal terminal; bawa pesannya bila ada. */
function failedEvent(payload: RunEventPayload): RunEvent | null {
  const message =
    typeof payload.error === 'string' && payload.error.length > 0
      ? payload.error
      : typeof payload.message === 'string' && payload.message.length > 0
        ? payload.message
        : 'run berhenti karena gagal';
  return { kind: 'error', message };
}

/** Pemetaan nama event gateway → pembuat event domain. */
const EVENT_MAP: Record<string, (payload: RunEventPayload, runId: string) => RunEvent | null> = {
  'message.delta': textEvent,
  'reasoning.available': reasoningEvent,
  'tool.started': toolStartEvent,
  'tool.completed': toolEndEvent,
  'approval.request': approvalEvent,
  // `error` dilaporkan gateway sebagai objek `{message}`. Tanpa pemetaan ini,
  // kegagalan provider (403/402/5xx) hilang dan UI menyimpan jawaban kosong.
  error: errorEvent,
  // Jawaban final juga dikirim utuh di sini; jalur ini menyelamatkan run yang
  // gagal sebelum satu pun `message.delta` sempat dikirim.
  'assistant.completed': completedEvent,
  'run.failed': failedEvent,
};

/** Terjemahkan satu event payload menjadi event domain, atau null. */
function toRunEvent(payload: RunEventPayload, runId: string): RunEvent | null {
  const builder = payload.event === undefined ? undefined : EVENT_MAP[payload.event];
  return builder === undefined ? null : builder(payload, runId);
}

function dispatch(
  payload: RunEventPayload,
  runId: string,
  onEvent: (event: RunEvent) => void,
): void {
  const event = toRunEvent(payload, runId);
  if (event !== null) {
    onEvent(event);
  }
}

/** Kirim jawaban approval untuk run yang sedang menunggu. */
export async function respondApproval(options: {
  port: number;
  apiKey: string;
  runId: string;
  choice: ApprovalChoice;
}): Promise<void> {
  const response = await fetch(
    `${gatewayBaseUrl(options.port)}/v1/runs/${encodeURIComponent(options.runId)}/approval`,
    {
      method: 'POST',
      headers: headers(options.apiKey, true),
      body: JSON.stringify({ choice: options.choice }),
    },
  );

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`approval ditolak gateway (${response.status}): ${detail.slice(0, 200)}`);
  }
}

/** Hentikan run yang sedang berjalan. */
export async function stopRun(options: {
  port: number;
  apiKey: string;
  runId: string;
}): Promise<void> {
  try {
    await fetch(
      `${gatewayBaseUrl(options.port)}/v1/runs/${encodeURIComponent(options.runId)}/stop`,
      {
        method: 'POST',
        headers: headers(options.apiKey, true),
        body: JSON.stringify({}),
      },
    );
  } catch {
    // run mungkin sudah selesai
  }
}
