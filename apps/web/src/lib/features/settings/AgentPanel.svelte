<script lang="ts">
/**
 * Panel perilaku agent.
 *
 * Harness lain (OpenCode, Claude Code, Cursor) membedakan mode "plan" (hanya
 * menganalisis) dan "build" (boleh mengubah), serta membatasi jumlah langkah
 * dan kapan minta izin. Ketiganya di sini bisa diatur user.
 */
import { Bot } from '@lucide/svelte';

import { Badge } from '$lib/components/ui/badge';
import { Button } from '$lib/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';
import { Input } from '$lib/components/ui/input';
import { Label } from '$lib/components/ui/label';
import * as Select from '$lib/components/ui/select';

import { apiPost } from '../../api/client.ts';
import { appConfig, refreshConfig } from '../../stores/app-config.svelte.ts';

const MODES = [
  { value: 'build', label: 'Build — boleh mengubah file & menjalankan perintah' },
  { value: 'plan', label: 'Plan — hanya analisis, tanpa mengubah apa pun' },
] as const;

const APPROVALS = [
  { value: 'manual', label: 'Manual — selalu minta izin (paling aman)' },
  { value: 'smart', label: 'Smart — agent menilai risiko sendiri' },
  { value: 'yolo', label: 'YOLO — tanpa izin (hati-hati)' },
] as const;

let agentMode = $state('build');
let approvalMode = $state('manual');
let maxTurns = $state('150');
let saving = $state(false);
let saved = $state(false);
let error = $state<string | null>(null);

let terakhir = $state('');

$effect(() => {
  const cfg = appConfig.value;
  if (cfg === undefined) return;
  const kunci = `${cfg.agentMode}|${cfg.approvalMode}|${cfg.maxTurns}`;
  if (kunci === terakhir) return;
  terakhir = kunci;
  agentMode = cfg.agentMode;
  approvalMode = cfg.approvalMode;
  maxTurns = String(cfg.maxTurns);
});

async function simpan(): Promise<void> {
  saving = true;
  saved = false;
  error = null;
  try {
    const nilai = Number(maxTurns);
    if (!Number.isInteger(nilai) || nilai < 1 || nilai > 500) {
      throw new Error('Batas langkah harus bilangan bulat 1–500');
    }
    await apiPost<Record<string, unknown>, unknown>('/api/agent', {
      agentMode,
      approvalMode,
      maxTurns: nilai,
    });
    await refreshConfig();
    saved = true;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal menyimpan';
  } finally {
    saving = false;
  }
}
</script>

<Card>
  <CardHeader>
    <div class="flex items-center justify-between">
      <CardTitle class="flex items-center gap-2 text-base font-semibold">
        <Bot class="size-4 text-muted-foreground" />
        Agent
      </CardTitle>
      <Badge variant="outline" class="font-mono">
        {appConfig.value?.agentMode ?? '…'}
      </Badge>
    </div>
  </CardHeader>

  <CardContent>
    <div class="flex flex-col gap-3">
      <div class="flex flex-col gap-1">
        <Label for="agent-mode" class="text-sm">Mode</Label>
        <Select.Root type="single" value={agentMode} onValueChange={(v) => (agentMode = v)}>
          <Select.Trigger id="agent-mode" class="h-8 w-full text-sm" aria-label="pilih mode agent">
            {MODES.find((m) => m.value === agentMode)?.label ?? agentMode}
          </Select.Trigger>
          <Select.Content>
            {#each MODES as mode (mode.value)}
              <Select.Item value={mode.value} label={mode.label}>{mode.label}</Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
        <p class="text-xs text-muted-foreground">
          Mode Plan membuat agent hanya membaca dan menyusun rencana.
        </p>
      </div>

      <div class="flex flex-col gap-1">
        <Label for="approval-mode" class="text-sm">Persetujuan tool</Label>
        <Select.Root
          type="single"
          value={approvalMode}
          onValueChange={(v) => (approvalMode = v)}
        >
          <Select.Trigger
            id="approval-mode"
            class="h-8 w-full text-sm"
            aria-label="pilih mode persetujuan"
          >
            {APPROVALS.find((m) => m.value === approvalMode)?.label ?? approvalMode}
          </Select.Trigger>
          <Select.Content>
            {#each APPROVALS as mode (mode.value)}
              <Select.Item value={mode.value} label={mode.label}>{mode.label}</Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>

      <div class="flex flex-col gap-1">
        <Label for="max-turns" class="text-sm">Batas langkah per turn</Label>
        <Input
          id="max-turns"
          type="number"
          min={1}
          max={500}
          bind:value={maxTurns}
          class="h-8 w-28 font-mono text-sm"
        />
        <p class="text-xs text-muted-foreground">
          Jumlah maksimum langkah (tool call) sebelum turn dihentikan. 1–500.
        </p>
      </div>

      <Button size="sm" class="self-start" disabled={saving} onclick={() => void simpan()}>
        {saving ? 'Menyimpan…' : 'Simpan pengaturan agent'}
      </Button>

      {#if saved}
        <p class="text-xs text-success">Pengaturan agent tersimpan.</p>
      {/if}
      {#if error}
        <p class="text-xs text-destructive">{error}</p>
      {/if}
    </div>
  </CardContent>
</Card>
