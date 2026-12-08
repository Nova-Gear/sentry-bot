/**
 * Dispatcher pesan WebSocket chat.
 *
 * Alur satu turn (via `/v1/runs` hermes):
 *  1. validasi (sesi, gateway, API key)
 *  2. simpan pesan user + broadcast `user-message`
 *  3. `POST /v1/runs` → dapat `run_id`
 *  4. langganan `GET /v1/runs/{id}/events` (SSE):
 *     teks → `assistant-delta`, tool → `activity`,
 *     `approval.request` → `approval-request` (agent berhenti menunggu user)
 *  5. selesai/gagal/approval → simpan hasil, broadcast status
 */
import type {
  ActivityItem,
  AgentMode,
  ApprovalChoiceValue,
  ChatAttachment,
  ContentBlock,
  SessionDetail,
} from '@sentry-bot/shared-types';
import { existsSync } from 'node:fs';
import { humanizeError } from '../agent/error-message.ts';
import type { GatewayProcess } from '../agent/gateway-process.ts';
import type { ApprovalChoice, RunEvent } from '../agent/run-client.ts';
import { respondApproval, startRun, stopRun, streamRunEvents } from '../agent/run-client.ts';
import { loadConfig, type StoredConfig } from '../store/config-store.ts';
import { resolveApiKey } from '../store/credentials.ts';
import { personaInstructions } from '../store/persona-store.ts';
import { appendMessage, getSession, saveSession } from '../store/session-store.ts';
import { runViaCli } from '../agent/agent-cli.ts';
import { autoCompact } from '../agent/auto-compact.ts';
import { instruksiPermissions, toolsetDariPermissions } from '../agent/agent-permissions.ts';
import { instruksiPlugins } from '../store/plugin-store.ts';
import { instruksiSkills } from '../store/skill-store.ts';
import { getAgent } from '../store/agent-store.ts';
import { workdirFor } from '../store/workdir-store.ts';
import { broadcast } from './hub.ts';

/**
 * Instruksi system yang dikirim bersama setiap run.
 *
 * Menggabungkan persona yang dipilih user dengan aturan mode agent. Mode `plan`
 * membuat agent hanya menganalisis tanpa mengubah apa pun — berguna untuk
 * meninjau rencana sebelum eksekusi.
 */
const PLAN_MODE_INSTRUCTION =
  'MODE PLAN aktif: hanya analisis dan usulkan rencana. JANGAN menulis atau ' +
  'mengubah file, JANGAN menjalankan perintah yang mengubah keadaan (mis. rm, ' +
  'mv, git commit, instalasi). Baca saja yang diperlukan, lalu sajikan rencana ' +
  'langkah demi langkah. Jika user meminta perubahan, jelaskan apa yang AKAN ' +
  'kamu lakukan alih-alih melakukannya.';

/**
 * Aturan konfigurasi aplikasi.
 *
 * Agent sebelumnya mengubah `config.yaml` hermes secara langsung lalu
 * melaporkan "Selesai". Akibatnya perubahan tidak tercatat di pengaturan
 * aplikasi dan status yang dilaporkan tidak benar. Aplikasi adalah pemilik
 * konfigurasi; perubahan harus lewat panel/API-nya.
 */
const KONFIGURASI_INSTRUCTION =
  'ATURAN KONFIGURASI: JANGAN mengedit `config.yaml` hermes atau file konfigurasi ' +
  'aplikasi secara langsung. Perubahan provider, model, kunci, server MCP, mode ' +
  'agent, dan tema dilakukan user lewat panel pengaturan aplikasi. Jika user ' +
  'meminta perubahan seperti itu, arahkan ke panel yang tepat (mis. Pengaturan → ' +
  'Server MCP → tempel JSON) dan jangan mengklaim sudah selesai bila belum ' +
  'dilakukan. Untuk tugas kode/file biasa, bekerja seperti biasa.';

/**
 * Folder kerja dikenal oleh aplikasi, tetapi endpoint `/v1/runs` hermes TIDAK
 * menerima parameter folder: seluruh tool agent selalu berjalan di direktori
 * home pengguna. Akibatnya agent menulis file ke `~/…` walau chat punya folder
 * proyek. Karena itu folder diberitahukan lewat instruksi dan ditegaskan agar
 * semua path absolut.
 */
/** Cari path absolut di output tool yang berada di luar folder kerja. */
/**
 * Periksa path pada ARGUMEN tool tulis/shell — bukan pada seluruh keluaran.
 *
 * Sebelumnya seluruh keluaran tool dipindai dengan regex `/Users/...` sehingga
 * teks biasa (mis. "/Users/nova/Library/Application" di pesan status) dianggap
 * pelanggaran. Itu memunculkan peringatan palsu SETELAH jawaban sudah tersimpan,
 * lalu turn dianggap gagal dan lock `busy` tertahan.
 */
function pathDiLuarWorkdir(
  namaTool: string,
  args: string,
  workdir: string | null,
): string | null {
  if (workdir === null || workdir.length === 0) {
    return null;
  }
  // Hanya tool yang MENULIS berkas. `terminal`/`read_file` sengaja tidak
  // diperiksa: perintah shell sering menyebut path di luar proyek secara sah
  // (mis. interpreter, skrip uji) dan itu memicu peringatan palsu yang dulu
  // menggagalkan turn.
  if (!['write_file', 'patch'].includes(namaTool)) {
    return null;
  }
  // Ambil path absolut dari argumen; cocokkan sebagai path utuh.
  const kandidat = args.match(/(?:^|[\s"'(=])(\/[^\s"',)]{3,})/g) ?? [];
  for (const mentah of kandidat) {
    const p = mentah.replace(/^[\s"'(=]+/, '');
    // Abaikan path sistem yang memang dibaca (mis. interpreter/python).
    if (p.startsWith('/usr/') || p.startsWith('/bin/') || p.startsWith('/etc/')) continue;
    const dalam = p === workdir || p.startsWith(workdir + '/');
    if (!dalam) {
      return p;
    }
  }
  return null;
}

/** Apakah CLI hermes tersedia untuk disiplin folder (di-cache setelah dicek). */
let cliDidukung: boolean | null = null;
function hasCliFolderSupport(): boolean {
  if (cliDidukung === null) {
    const kandidat = [
      process.env['SENTRY_BOT_HERMES_BIN'],
      `${process.env['HOME'] ?? ''}/.local/bin/hermes`,
      '/usr/local/bin/hermes',
      '/opt/homebrew/bin/hermes',
    ].filter((p): p is string => typeof p === 'string' && p.length > 0);
    cliDidukung = kandidat.some((p) => existsSync(p));
  }
  return cliDidukung;
}

function kerjaInstruction(workdir: string | null): string {
  if (workdir === null || workdir.length === 0) {
    return '';
  }
  return (
    `FOLDER KERJA: ${workdir}. Semua file yang kamu buat, ubah, atau baca HARUS ` +
    `memakai path absolut di dalam folder ini. JANGAN menulis ke folder home ` +
    `(~) atau folder lain di luarnya. Bila membuat file baru, tulis sebagai ` +
    `${workdir}/<nama-file>.`
  );
}

function buildInstructions(
  personaId: string | undefined,
  mode: AgentMode,
  workdir: string | null,
  agentId?: string,
  skillIds: readonly string[] = [],
  pluginIds: readonly string[] = [],
): string | null {
  const bagian: string[] = [KONFIGURASI_INSTRUCTION];
  // Skill aktif sesi: instruksinya disuntikkan ke system prompt.
  const skill = instruksiSkills(skillIds, workdir);
  if (skill !== null) {
    bagian.push(skill);
  }
  // Plugin aktif: instruksi tambahan (plugin tidak menjalankan kode asing).
  const plugin = instruksiPlugins(pluginIds, workdir);
  if (plugin !== null) {
    bagian.push(plugin);
  }
  // System prompt agent kustom (kalau sesi memakai agent).
  if (agentId !== undefined) {
    const agent = getAgent(agentId, workdir);
    if (agent !== null) {
      if (agent.system.length > 0) {
        bagian.push(agent.system);
      }
      // Tegaskan batasan tool ke agent (lapisan teks; lapisan keras = toolset).
      const batas = instruksiPermissions(agent.permissions);
      if (batas !== null) {
        bagian.push(batas);
      }
    }
  }
  const kerja = kerjaInstruction(workdir);
  if (kerja.length > 0) {
    bagian.push(kerja);
  }
  if (mode === 'plan') {
    bagian.push(PLAN_MODE_INSTRUCTION);
  }
  if (personaId !== undefined) {
    const persona = personaInstructions(personaId);
    if (persona !== null && persona.length > 0) {
      bagian.push(persona);
    }
  }
  return bagian.length === 0 ? null : bagian.join('\n\n');
}

interface Runtime {
  readonly gateway: GatewayProcess;
}

interface TurnContext {
  readonly sessionId: string;
  readonly assistantId: string;
  readonly gateway: GatewayProcess;
  readonly config: StoredConfig;
  readonly previousResponseId: string | null;
  readonly attachments: readonly ChatAttachment[];
  /** System prompt persona untuk sesi ini (opsional). */
  readonly instructions: string | null;
  /** Folder kerja sesi; dipakai untuk memeriksa path yang disentuh agent. */
  readonly workdir: string | null;
  /** Toolset yang dilarang oleh permissions agent kustom. */
  readonly dilarangToolsets: readonly string[];
}

let runtime: Runtime | null = null;
let currentAbort: AbortController | null = null;
let busy = false;
/**
 * Batas waktu lock `busy`. Bila turn tidak selesai dalam waktu ini (mis. proses
 * hermes mati tanpa event penutup), lock dilepas agar UI tidak terkunci
 * permanen dengan pesan "Masih ada balasan yang berjalan".
 */
const BUSY_TIMEOUT_MS = 10 * 60_000;
let busyTimer: ReturnType<typeof setTimeout> | null = null;

function setBusy(nilai: boolean): void {
  busy = nilai;
  if (busyTimer !== null) {
    clearTimeout(busyTimer);
    busyTimer = null;
  }
  if (nilai) {
    busyTimer = setTimeout(() => {
      if (busy) {
        busy = false;
        busyTimer = null;
        broadcast({ type: 'busy', busy: false });
      }
    }, BUSY_TIMEOUT_MS);
  }
}
let currentRunId: string | null = null;
/** Run yang sedang menunggu approval: runId → sesi pemiliknya. */
const pendingApprovals = new Map<string, string>();

export function configureRuntime(next: Runtime): void {
  runtime = next;
}

export function isBusy(): boolean {
  return busy;
}

function sendError(message: string, sessionId: string | null): void {
  broadcast({ type: 'error', sessionId, message });
}

function activityItem(
  id: string,
  name: string,
  detail: string | null,
  status: ActivityItem['status'],
): ActivityItem {
  return { id, kind: 'tool', title: name, detail, status, at: Date.now() };
}

type Validation =
  | { readonly error: string }
  | { readonly detail: SessionDetail; readonly config: StoredConfig };

/**
 * Tunggu gateway mencapai `ready`, maksimal `timeoutMs`.
 *
 * Gateway di-start/di-restart di latar; request chat yang datang lebih dulu
 * sebaiknya menunggu sebentar daripada langsung gagal.
 */
async function waitGatewayReady(
  gateway: { status: string },
  timeoutMs: number,
): Promise<boolean> {
  const batas = Date.now() + timeoutMs;
  while (Date.now() < batas) {
    if (gateway.status === 'ready') {
      return true;
    }
    // `error` sering hanya transisi: hermes berhenti dengan kode 1 lalu revive
    // ("so the service manager can revive the gateway"). Jangan langsung gagal;
    // tunggu sampai batas waktu.

    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return gateway.status === 'ready';
}

/** Semua pemeriksaan awal; tidak ada efek samping. */
async function validateTurn(sessionId: string | null): Promise<Validation> {
  if (runtime === null) {
    return { error: 'Runtime backend belum siap' };
  }
  if (busy) {
    return { error: 'Masih ada balasan yang berjalan' };
  }
  const detail = sessionId === null ? null : getSession(sessionId);
  if (sessionId === null || detail === null) {
    return { error: 'Sesi tidak ditemukan' };
  }
  if (runtime.gateway.status !== 'ready') {
    // Gateway bisa sedang transisi (start/restart di latar memakan ~20 detik).
    // Jangan langsung menolak: beri waktu singkat agar chat pertama tidak
    // gagal hanya karena kebetulan datang saat gateway belum selesai naik.
    const siap = await waitGatewayReady(runtime.gateway, 25_000);
    if (!siap) {
      const detail = runtime.gateway.error;
      return {
        error:
          detail === null
            ? 'Gateway hermes belum siap. Periksa status engine.'
            : `Gateway hermes gagal start: ${detail}`,
      };
    }
  }

  const config = loadConfig();
  const key = await resolveApiKey(config.provider);
  if (key === null) {
    return { error: 'API key provider belum diisi. Simpan API key DeepSeek terlebih dahulu.' };
  }
  return { detail, config };
}

/**
 * Simpan/perbarui activity di sesi.
 *
 * Satu tool call menghasilkan dua event (start & end) dengan id sama, jadi
 * entri yang sudah ada diperbarui, bukan diduplikasi.
 */
function recordActivity(sessionId: string, item: ActivityItem): void {
  const session = getSession(sessionId);
  if (session === null) {
    return;
  }
  const exists = session.activity.some((entry) => entry.id === item.id);
  const activity = exists
    ? session.activity.map((entry) => (entry.id === item.id ? item : entry))
    : [...session.activity, item];
  saveSession({ ...session, activity });
}

/** Pemeta event run → event WebSocket + akumulasi teks. */
function createForwarder(context: TurnContext) {
  let streamedText = '';
  let runError: string | null = null;
  const toolNames = new Map<string, string>();
  /** Argumen tiap tool, dipakai memeriksa path saat tool selesai. */
  const toolArgs = new Map<string, string>();

  const forward = (event: RunEvent): void => {
    switch (event.kind) {
      case 'text': {
        // Buang newline pembuka (muncul setelah tool) agar streaming tidak
        // menampilkan dua baris kosong sebelum jawaban.
        const delta =
          streamedText.length === 0 ? event.delta.replace(/^\n+/, '') : event.delta;
        if (delta.length === 0) {
          return;
        }
        streamedText += delta;
        broadcast({
          type: 'assistant-delta',
          sessionId: context.sessionId,
          messageId: context.assistantId,
          delta,
        });
        return;
      }
      case 'tool-start': {
        toolNames.set(event.id, event.name);
        toolArgs.set(event.id, event.args);
        const item = activityItem(event.id, event.name, event.args.slice(0, 200), 'running');
        // Disimpan ke sesi agar riwayat tool tetap ada setelah reload.
        recordActivity(context.sessionId, item);
        broadcast({ type: 'activity', sessionId: context.sessionId, item });
        return;
      }
      case 'tool-end': {
        const nama = toolNames.get(event.id) ?? 'tool';
        const item = activityItem(event.id, nama, event.output.slice(0, 200), 'ok');
        recordActivity(context.sessionId, item);
        broadcast({ type: 'activity', sessionId: context.sessionId, item });

        // Peringatan bila agent menulis/merujuk file di luar folder sesi.
        // Endpoint hermes tidak bisa dipaksa ke folder tertentu, jadi lebih baik
        // memberi tahu user daripada membiarkan file "nyasar" tanpa kabar.
        // Peringatan saja (kind: activity), BUKAN error: mengirim `error` dulu
        // membuat turn dianggap gagal. Turn tetap harus selesai normal.
        try {
          const luar = pathDiLuarWorkdir(nama, toolArgs.get(event.id) ?? '', context.workdir);
          if (luar !== null) {
            const peringatan = {
              id: `luar-${event.id}`,
              kind: 'task' as const,
              title: 'peringatan: di luar folder proyek',
              detail: `${luar} — folder chat: ${context.workdir ?? '(belum diset)'}`,
              status: 'error' as const,
              at: Date.now(),
            };
            recordActivity(context.sessionId, peringatan);
            broadcast({ type: 'activity', sessionId: context.sessionId, item: peringatan });
          }
        } catch {
          // pemeriksaan path tidak boleh menggagalkan turn
        }
        return;
      }
      case 'approval':
        pendingApprovals.set(event.runId, context.sessionId);
        broadcast({
          type: 'approval-request',
          sessionId: context.sessionId,
          runId: event.runId,
          tool: event.tool,
          reason: event.reason,
          choices: event.choices,
        });
        return;
      case 'error':
        // Kegagalan provider (403/402/5xx) harus terlihat oleh user, bukan
        // berakhir sebagai jawaban kosong.
        runError = event.message;
        sendError(humanizeError(event.message), context.sessionId);
        return;
      case 'completed':
        // Jawaban final utuh. Bila delta sudah mengalir, jangan duplikasi;
        // bila kosong (run gagal sebelum delta), tampilkan teks final ini.
        if (streamedText.trim().length === 0) {
          streamedText += event.text;
          broadcast({
            type: 'assistant-delta',
            sessionId: context.sessionId,
            messageId: context.assistantId,
            delta: event.text,
          });
        }
        return;
      default:
        return;
    }
  };

  return { forward, getText: () => streamedText, getError: () => runError };
}

function persistAnswer(
  sessionId: string,
  assistantId: string,
  text: string,
  responseId: string | null,
  runError: string | null = null,
  tokensUsed?: number,
  reasoning?: string | null,
): void {
  // Bila run gagal tanpa teks (provider menolak: 403/402/5xx), simpan pesan
  // actionable supaya riwayat tidak berisi bubble kosong.
  // Gateway mengirim `\n\n` di awal teks ketika turn memakai tool (hasil tool
  // dipisahkan newline). Rapi-kan agar bubble jawaban tidak diawali baris kosong.
  const bersih = text.replace(/^\n+/, '').replace(/\s+$/, '');
  const body =
    bersih.length > 0
      ? bersih
      : runError !== null
        ? `(${humanizeError(runError)})`
        : '(agent menyelesaikan run tanpa teks jawaban — cek panel aktivitas)';

  appendMessage(
    sessionId,
    {
      id: assistantId,
      role: 'assistant',
      blocks: [{ type: 'text', text: body }],
      createdAt: Date.now(),
      ...(tokensUsed === undefined ? {} : { tokensUsed }),
      ...(reasoning === undefined || reasoning === null || reasoning.length === 0
        ? {}
        : { reasoning }),
    },
    false,
  );

  const after = getSession(sessionId);
  if (after !== null && responseId !== null && responseId !== after.hermesSessionId) {
    saveSession({ ...after, hermesSessionId: responseId });
  }
}

function finishTurn(sessionId: string, assistantId: string, tokensUsed = 0): void {
  currentAbort = null;
  currentRunId = null;
  setBusy(false);
  broadcast({ type: 'assistant-done', sessionId, messageId: assistantId, tokensUsed });
  broadcast({ type: 'busy', busy: false });
}

/** Simpan teks parsial (mis. saat dihentikan) ke sesi. */
function persistPartial(context: TurnContext, text: string, label: string): void {
  appendMessage(
    context.sessionId,
    {
      id: context.assistantId,
      role: 'assistant',
      blocks: [{ type: 'text', text: text.length > 0 ? text : label }],
      createdAt: Date.now(),
    },
    false,
  );
}

async function runTurn(context: TurnContext, text: string): Promise<void> {
  const { forward, getText, getError } = createForwarder(context);
  const gatewayOptions = {
    port: context.gateway.options.port,
    apiKey: context.gateway.options.apiKey,
  };

  // Folder kerja wajib dihormati. `/v1/runs` tidak punya parameter folder
  // (diuji: cwd/working_directory/in/directory/workspace/root diabaikan),
  // jadi bila sesi punya folder, agent dijalankan lewat CLI `--in`.
  const pakaiCli = context.workdir !== null && context.workdir.length > 0 && hasCliFolderSupport();

  try {
    if (pakaiCli) {
      const hasil = await runViaCli({
        workdir: context.workdir as string,
        text,
        instructions: context.instructions,
        resumeId: context.previousResponseId,
        provider: context.config.provider,
        model: context.config.model,
        maxTurns: context.config.maxTurns,
        yolo: context.config.approvalMode === 'yolo',
        dilarangToolsets: context.dilarangToolsets,
        ...(currentAbort === null ? {} : { signal: currentAbort.signal }),
        onDelta: (delta) => {
          forward({ kind: 'text', delta });
        },
        onTool: ({ id, name, args, output, selesai }) => {
          // Panel aktivitas: tool dari CLI sebelumnya tidak pernah muncul.
          if (selesai) {
            forward({ kind: 'tool-end', id, output: output ?? '' });
          } else {
            forward({ kind: 'tool-start', id, name, args });
          }
        },
      });
      if (currentAbort?.signal.aborted === true) {
        persistPartial(context, getText(), '(dihentikan)');
        finishTurn(context.sessionId, context.assistantId);
        return;
      }
      // Simpan todo terakhir agar panel tetap menampilkannya setelah reload.
      if (hasil.todos !== null && hasil.todos.length > 0) {
        const sesi = getSession(context.sessionId);
        if (sesi !== null) {
          saveSession({ ...sesi, todos: hasil.todos, updatedAt: Date.now() });
        }
        broadcast({ type: 'activity', sessionId: context.sessionId, item: {
          id: `todo-${Date.now()}`,
          kind: 'task',
          title: 'todo',
          detail: `${hasil.todos.filter((t) => t.status === 'completed').length}/${hasil.todos.length} selesai`,
          status: 'ok',
          at: Date.now(),
        } });
      }

      // `finally` WAJIB: bila persistAnswer melempar (mis. berkas sesi gagal
      // ditulis), tanpa ini `busy` tertahan selamanya dan semua chat berikutnya
      // ditolak dengan "Masih ada balasan yang berjalan".
      try {
        persistAnswer(
          context.sessionId,
          context.assistantId,
          hasil.text.trim(),
          hasil.sessionId,
          getError(),
          hasil.tokens?.total,
          hasil.reasoning,
        );
      } finally {
        finishTurn(context.sessionId, context.assistantId, hasil.tokens?.total ?? 0);
      }
      return;
    }

    {
    const runId = await startRun(
      {
        ...gatewayOptions,
        model: context.config.model,
        previousResponseId: context.previousResponseId,
        text,
        ...(context.instructions === null ? {} : { instructions: context.instructions }),
        attachments: context.attachments.map((item) => ({
          path: item.path,
          name: item.name,
          kind: item.kind,
        })),
      },
      currentAbort?.signal,
    );

    currentRunId = runId;
    await streamRunEvents({ ...gatewayOptions, runId }, forward, currentAbort?.signal);

    // Run selesai (stream ditutup server). Bila approval masih menunggu,
    // jangan selesaikan turn — agent akan lanjut setelah dijawab.
    if (pendingApprovals.has(runId)) {
      return;
    }

    persistAnswer(context.sessionId, context.assistantId, getText(), runId, getError());
    finishTurn(context.sessionId, context.assistantId);
    }
  } catch (cause) {
    const aborted = currentAbort?.signal.aborted === true;
    if (aborted) {
      persistPartial(context, getText(), '(dihentikan)');
      finishTurn(context.sessionId, context.assistantId);
      return;
    }
    sendError(
      humanizeError(cause instanceof Error ? cause.message : 'gagal chat'),
      context.sessionId,
    );
    finishTurn(context.sessionId, context.assistantId);
  }
}

export async function handleSendChat(
  text: string,
  sessionId: string | null,
  attachments: readonly ChatAttachment[] = [],
): Promise<void> {
  const checked = await validateTurn(sessionId);
  if ('error' in checked) {
    sendError(checked.error, sessionId);
    return;
  }
  if (sessionId === null || runtime === null) {
    return;
  }

  // Auto-compact: ringkas konteks bila hampir penuh SEBELUM turn ini dikirim,
  // supaya percakapan panjang tidak gagal karena melebihi batas model.
  // Dibungkus try: kegagalan ringkasan tidak boleh menghalangi turn, dan tidak
  // boleh meninggalkan lock `busy` (autoCompact sendiri tidak pernah melempar).
  const kompak = await autoCompact(sessionId).catch(() => ({ terjadi: false, pesan: undefined }));
  if (kompak.pesan !== undefined) {
    const item = {
      id: `compact-${Date.now()}`,
      kind: 'task' as const,
      title: kompak.terjadi ? 'auto-compact' : 'auto-compact gagal',
      detail: kompak.pesan,
      status: (kompak.terjadi ? 'ok' : 'error') as 'ok' | 'error',
      at: Date.now(),
    };
    // Disimpan juga agar tetap terlihat setelah reload.
    recordActivity(sessionId, item);
    broadcast({ type: 'activity', sessionId, item });
  }

  const userId = crypto.randomUUID();
  const assistantId = crypto.randomUUID();
  const attachmentBlocks: ContentBlock[] = attachments.map((item) => ({
    type: 'text',
    text: `[lampiran: ${item.name}]`,
  }));

  appendMessage(sessionId, {
    id: userId,
    role: 'user',
    blocks: [{ type: 'text', text }, ...attachmentBlocks],
    createdAt: Date.now(),
  });
  broadcast({ type: 'user-message', sessionId, messageId: userId, text });

  setBusy(true);
  broadcast({ type: 'busy', busy: true });
  broadcast({ type: 'assistant-start', sessionId, messageId: assistantId });

  currentAbort = new AbortController();

  try {
    await runTurn(
      {
        sessionId,
        assistantId,
        gateway: runtime.gateway,
        config: checked.config,
        previousResponseId: checked.detail.hermesSessionId ?? null,
        attachments,
        workdir: workdirFor(sessionId),
        dilarangToolsets: (() => {
          const kerja = workdirFor(sessionId);
          const ag = checked.detail.agentId;
          const dilarangAgent =
            ag === undefined
              ? ([] as readonly string[])
              : (() => {
                  const def = getAgent(ag, kerja);
                  return def === null ? [] : toolsetDariPermissions(def.permissions).dilarang;
                })();
          // Plugin boleh MEMINTA toolset tambahan, tetapi larangan agent tetap
          // menang supaya batasan keamanan tidak bisa diakali plugin.
          return dilarangAgent;
        })(),
        instructions: buildInstructions(
          checked.detail.personaId,
          loadConfig().agentMode,
          workdirFor(sessionId),
          checked.detail.agentId,
          checked.detail.skillIds ?? [],
          checked.detail.pluginIds ?? [],
        ),
      },
      text,
    );
  } catch (cause) {
    // runTurn sudah menangani error-nya sendiri; ini hanya jaring pengaman
    // supaya lock `busy` tidak pernah tertahan karena exception tak terduga.
    sendError(humanizeError(cause instanceof Error ? cause.message : 'gagal chat'), sessionId);
    finishTurn(sessionId, assistantId);
  }
}

/** Jawab permintaan approval dari user. */
export async function handleApproval(runId: string, choice: ApprovalChoiceValue): Promise<void> {
  if (runtime === null) {
    return;
  }
  const sessionId = pendingApprovals.get(runId) ?? null;
  const gatewayOptions = {
    port: runtime.gateway.options.port,
    apiKey: runtime.gateway.options.apiKey,
  };

  try {
    await respondApproval({ ...gatewayOptions, runId, choice: choice as ApprovalChoice });
  } catch (cause) {
    sendError(cause instanceof Error ? cause.message : 'approval gagal dikirim', sessionId);
    // Tetap lepaskan lock: kalau approval tidak bisa dikirim, turn ini harus
    // ditutup agar UI tidak terkunci selamanya.
    releaseAfterApprovalFailure(runId, sessionId);
    return;
  }

  pendingApprovals.delete(runId);
  if (sessionId !== null) {
    broadcast({ type: 'approval-resolved', sessionId, runId, choice });
  }

  if (choice === 'deny') {
    // Agent tidak akan melanjutkan tool ini: hentikan run dan tutup turn.
    if (sessionId !== null) {
      void stopRun({ ...gatewayOptions, runId });
      if (currentRunId === runId) {
        finishTurn(sessionId, '');
      }
    }
    return;
  }

  // Disetujui: server melanjutkan run. SSE yang sudah terbuka tetap mengalir,
  // dan turn ditutup saat stream selesai (lihat `runTurn`).
}

/** Bersihkan state turn ketika approval gagal dikirim ke gateway. */
function releaseAfterApprovalFailure(runId: string, sessionId: string | null): void {
  pendingApprovals.delete(runId);
  currentAbort?.abort();
  if (sessionId !== null && currentRunId === runId) {
    finishTurn(sessionId, '');
  }
}

export function stopGeneration(): void {
  currentAbort?.abort();
  if (runtime !== null && currentRunId !== null) {
    void stopRun({
      port: runtime.gateway.options.port,
      apiKey: runtime.gateway.options.apiKey,
      runId: currentRunId,
    });
    pendingApprovals.delete(currentRunId);
  }
  // Lock turn SELALU dilepas: user menekan hentikan berarti ingin segera bebas,
  // termasuk saat agent menunggu approval, saat SSE menggantung, atau saat
  // tool-call gagal tanpa menutup turn. Tanpa ini UI terkunci sampai reload.
  if (busy) {
    const sessionId = pendingApprovals.values().next().value ?? null;
    clearBusy();
    broadcast({ type: 'busy', busy: false });
    if (typeof sessionId === 'string') {
      broadcast({ type: 'assistant-done', sessionId, messageId: '', tokensUsed: 0 });
    }
  }
}

/** Lepas status sibuk tanpa broadcast (dipakai jalur darurat). */
function clearBusy(): void {
  setBusy(false);
  currentAbort = null;
  currentRunId = null;
}
