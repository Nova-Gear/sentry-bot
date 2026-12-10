<script lang="ts">
/**
 * ModePicker — pemilih mode agent (Build/Plan) di header.
 *
 * Dulu mode ini hanya ada di panel pengaturan, padahal dipakai hampir setiap
 * sesi: sebelum mengubah kode orang meninjau rencana dulu (Plan), lalu
 * mengeksekusi (Build). Menaruhnya di pengaturan memaksa buka-tutup panel
 * setiap kali. Sekarang satu klik di header, tepat di samping pemilih model.
 */
import { Bot, ClipboardList, Hammer } from '@lucide/svelte';

import { Button } from '$lib/components/ui/button';
import * as DropdownMenu from '$lib/components/ui/dropdown-menu';

import { apiPost } from '../../api/client.ts';
import { appConfig, refreshConfig } from '../../stores/app-config.svelte.ts';

const APPROVALS = [
  { value: 'manual', label: 'Manual', ket: 'Selalu minta izin sebelum tool berisiko' },
  { value: 'smart', label: 'Smart', ket: 'Agent menilai risikonya sendiri' },
  { value: 'yolo', label: 'Tanpa izin', ket: 'Semua tool langsung jalan (hati-hati)' },
] as const;

const MODES = [
  {
    value: 'build',
    label: 'Build',
    ket: 'Boleh mengubah file & menjalankan perintah',
    icon: Hammer,
  },
  {
    value: 'plan',
    label: 'Plan',
    ket: 'Hanya analisis, tidak mengubah apa pun',
    icon: ClipboardList,
  },
] as const;

let busy = $state(false);
let error = $state<string | null>(null);

const aktif = $derived(appConfig.value?.agentMode ?? 'build');
const approvalAktif = $derived(appConfig.value?.approvalMode ?? 'manual');
const approvalInfo = $derived(APPROVALS.find((a) => a.value === approvalAktif) ?? APPROVALS[0]);

async function pilihApproval(mode: 'manual' | 'smart' | 'yolo'): Promise<void> {
  if (busy || mode === approvalAktif) return;
  busy = true;
  error = null;
  try {
    await apiPost<{ approvalMode: string }, unknown>('/api/agent', { approvalMode: mode });
    await refreshConfig();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal mengubah persetujuan';
  } finally {
    busy = false;
  }
}
const info = $derived(MODES.find((m) => m.value === aktif) ?? MODES[0]);

async function pilih(mode: 'build' | 'plan'): Promise<void> {
  if (busy || mode === aktif) return;
  busy = true;
  error = null;
  try {
    await apiPost<{ agentMode: string }, unknown>('/api/agent', { agentMode: mode });
    await refreshConfig();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal mengubah mode';
  } finally {
    busy = false;
  }
}
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant="ghost"
        size="sm"
        class="shrink-0 gap-1.5 {aktif === 'plan' ? 'bg-primary/10 text-primary' : 'text-muted-foreground'}"
        aria-label="mode agent: {info.label}"
        title={error ?? info.ket}
      >
        <info.icon class="size-3.5 shrink-0" />
        <span class="text-xs">{busy ? '…' : info.label}</span>
        {#if approvalAktif !== 'manual'}
          <span class="rounded bg-muted px-1 text-[10px] text-muted-foreground">{approvalInfo.label}</span>
        {/if}
      </Button>
    {/snippet}
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="end" class="w-64">
    <DropdownMenu.Label class="text-xs text-muted-foreground">mode agent</DropdownMenu.Label>
    {#each MODES as mode (mode.value)}
      <DropdownMenu.Item
        disabled={busy}
        onSelect={() => void pilih(mode.value)}
        class="flex flex-col items-start gap-0.5"
      >
        <span class="flex w-full items-center gap-2 {mode.value === aktif ? 'text-primary' : ''}">
          <mode.icon class="size-3.5" />
          <span class="font-medium">{mode.label}</span>
          {#if mode.value === aktif}
            <span class="ml-auto text-xs">aktif</span>
          {/if}
        </span>
        <span class="pl-5 text-xs text-muted-foreground">{mode.ket}</span>
      </DropdownMenu.Item>
    {/each}
    <DropdownMenu.Separator />
    <DropdownMenu.Label class="text-xs text-muted-foreground">persetujuan tool</DropdownMenu.Label>
    {#each APPROVALS as a (a.value)}
      <DropdownMenu.Item
        disabled={busy}
        onSelect={() => void pilihApproval(a.value)}
        class="flex flex-col items-start gap-0.5"
      >
        <span class="flex w-full items-center gap-2 {a.value === approvalAktif ? 'text-primary' : ''}">
          <span class="font-medium">{a.label}</span>
          {#if a.value === approvalAktif}
            <span class="ml-auto text-xs">aktif</span>
          {/if}
        </span>
        <span class="text-xs text-muted-foreground">{a.ket}</span>
      </DropdownMenu.Item>
    {/each}
  </DropdownMenu.Content>
</DropdownMenu.Root>
