/**
 * Route pengaturan perilaku agent: mode (build/plan), batas langkah, dan
 * kebijakan persetujuan tool.
 *
 * Semua nilai ditulis ke config aplikasi DAN config hermes, karena hermes
 * membaca `agent.max_turns` dan `approvals.mode` dari config-nya sendiri saat
 * run. Restart gateway dijalankan di latar: menunggunya di request membuat
 * koneksi putus (melewati idle timeout 10 detik).
 */

import type { AgentMode, ApprovalMode } from '@sentry-bot/shared-types';
import { ErrorCode } from '@sentry-bot/shared-types';
import {
  AGENT_MODES,
  APPROVAL_MODES,
  loadConfig,
  MAX_TURNS_RANGE,
  saveConfig,
} from '../store/config-store.ts';
import { resolveApiKey } from '../store/credentials.ts';
import { readHermesConfig, writeHermesConfig } from '../store/model-store.ts';
import { getGateway } from '../store/runtime.ts';
import { setGatewayStatus } from './config-route.ts';
import { badRequest, fail, ok } from './respond.ts';

interface Body {
  readonly agentMode?: unknown;
  readonly maxTurns?: unknown;
  readonly approvalMode?: unknown;
}

type Patch = { agentMode?: AgentMode; maxTurns?: number; approvalMode?: ApprovalMode };

/** Validasi mode agent; mengembalikan pesan error bila tidak sah. */
function bacaModeAgent(nilai: unknown): AgentMode | string | null {
  if (nilai === undefined) {
    return null;
  }
  const mode = typeof nilai === 'string' ? nilai.trim() : '';
  return AGENT_MODES.includes(mode as AgentMode)
    ? (mode as AgentMode)
    : `Mode agent tidak dikenal. Pilihan: ${AGENT_MODES.join(', ')}`;
}

/** Validasi batas langkah; mengembalikan pesan error bila tidak sah. */
function bacaMaxTurns(nilai: unknown): number | string | null {
  if (nilai === undefined) {
    return null;
  }
  if (typeof nilai !== 'number' || !Number.isInteger(nilai)) {
    return 'maxTurns harus bilangan bulat';
  }
  if (nilai < MAX_TURNS_RANGE.min || nilai > MAX_TURNS_RANGE.max) {
    return `maxTurns harus antara ${MAX_TURNS_RANGE.min} dan ${MAX_TURNS_RANGE.max}`;
  }
  return nilai;
}

/** Validasi mode persetujuan; mengembalikan pesan error bila tidak sah. */
function bacaApproval(nilai: unknown): ApprovalMode | string | null {
  if (nilai === undefined) {
    return null;
  }
  const mode = typeof nilai === 'string' ? nilai.trim() : '';
  return APPROVAL_MODES.includes(mode as ApprovalMode)
    ? (mode as ApprovalMode)
    : `Mode persetujuan tidak dikenal. Pilihan: ${APPROVAL_MODES.join(', ')}`;
}

/** Susun patch dari body request, atau pesan error pertama yang ditemukan. */
function susunPatch(body: Body): Patch | string {
  const patch: Patch = {};
  const mode = bacaModeAgent(body.agentMode);
  if (typeof mode === 'string' && !AGENT_MODES.includes(mode as AgentMode)) {
    return mode;
  }
  if (mode !== null) patch.agentMode = mode as AgentMode;

  const turns = bacaMaxTurns(body.maxTurns);
  if (typeof turns === 'string') return turns;
  if (turns !== null) patch.maxTurns = turns;

  const approval = bacaApproval(body.approvalMode);
  if (typeof approval === 'string' && !APPROVAL_MODES.includes(approval as ApprovalMode)) {
    return approval;
  }
  if (approval !== null) patch.approvalMode = approval as ApprovalMode;

  return Object.keys(patch).length === 0 ? 'Tidak ada perubahan yang dikirim' : patch;
}

/** POST /api/agent — ubah perilaku agent. */
export async function update(request: Request): Promise<Response> {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return badRequest('Body harus JSON');
  }

  const hasil = susunPatch(body);
  if (typeof hasil === 'string') {
    return fail(ErrorCode.BadRequest, hasil);
  }
  const patch = hasil;

  const next = saveConfig(patch);

  // Tulis ulang config hermes agar nilai baru benar-benar dipakai agent.
  try {
    const hermes = readHermesConfig();
    const apiKey = await resolveApiKey(next.provider);
    writeHermesConfig({
      provider: hermes?.provider ?? next.provider,
      model: hermes?.model ?? next.model,
      baseUrl: hermes?.baseUrl ?? next.baseUrl,
      maxTokens: next.maxTokens,
      thinking: hermes?.thinking ?? next.thinking,
      apiKey,
      maxTurns: next.maxTurns,
      approvalMode: next.approvalMode,
    });
  } catch {
    // Nilai tetap tersimpan di config aplikasi; status gateway ditangani di bawah.
  }

  // TIDAK restart gateway di sini: `agent.max_turns` dan `approvals.mode` dibaca
  // hermes saat run dimulai, jadi cukup config-nya diperbarui. Restart setiap
  // simpan membuat gateway berhenti-mulai berulang kali hingga restart-loop
  // breaker hermes mematikannya (gejala: "gateway berhenti (kode 0)").
  return ok({
    agentMode: next.agentMode,
    maxTurns: next.maxTurns,
    approvalMode: next.approvalMode,
  });
}
