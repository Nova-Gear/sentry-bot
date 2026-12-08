<script lang="ts">
/**
 * AgentPicker — memilih agent kustom untuk sesi aktif.
 *
 * Agent berasal dari berkas `.md` (format OpenCode) di folder data aplikasi
 * atau di folder proyek. Memilih agent menetapkan `agentId` pada sesi; system
 * prompt agent dipakai pada setiap turn berikutnya.
 */
import { Bot, Check } from '@lucide/svelte';

import { Button } from '$lib/components/ui/button';
import * as DropdownMenu from '$lib/components/ui/dropdown-menu';

import { apiGet, apiPost } from '../../api/client.ts';
import { chat } from '../../stores/chat.svelte.ts';

interface Agent {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly mode: 'primary' | 'subagent' | 'all';
  readonly source: 'global' | 'project';
}

let agents = $state<readonly Agent[]>([]);
let aktifId = $state<string | null>(null);
let busy = $state(false);
let galat = $state<string | null>(null);

const aktif = $derived(agents.find((a) => a.id === aktifId) ?? null);
const label = $derived(aktif?.name ?? 'Tanpa agent');

async function muat(): Promise<void> {
  try {
    const d = await apiGet<{ agents: readonly Agent[] }>('/api/agents');
    agents = d.agents;
    if (chat.activeId !== null) {
      const res = await fetch(`/api/session?id=${encodeURIComponent(chat.activeId)}`, {
        headers: { Accept: 'application/json' },
      });
      const body = (await res.json()) as { ok: boolean; data?: { agentId?: string } };
      aktifId = body.ok && body.data ? (body.data.agentId ?? null) : null;
    }
  } catch {
    // panel tetap tampil walau gagal memuat
  }
}

async function pilih(id: string | null): Promise<void> {
  if (chat.activeId === null) {
    galat = 'Buat chat dulu';
    return;
  }
  busy = true;
  galat = null;
  try {
    await apiPost<{ agentId: string | null }, unknown>(
      `/api/agents/active?session=${encodeURIComponent(chat.activeId)}`,
      { agentId: id },
    );
    aktifId = id;
  } catch (cause) {
    galat = cause instanceof Error ? cause.message : 'gagal memilih agent';
  } finally {
    busy = false;
  }
}

$effect(() => {
  void chat.activeId;
  void muat();
});
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant="outline"
        size="sm"
        class="max-w-36 gap-1.5 {aktif !== null ? 'border-primary/60 text-primary' : ''}"
        aria-label="agent: {label}"
        title={aktif?.description ?? 'Pilih agent kustom'}
      >
        <Bot class="size-3.5 shrink-0" />
        <span class="truncate text-xs">{busy ? '…' : label}</span>
      </Button>
    {/snippet}
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="end" class="w-72">
    <DropdownMenu.Label class="text-xs text-muted-foreground">agent</DropdownMenu.Label>
    <DropdownMenu.Item disabled={busy} onSelect={() => void pilih(null)}>
      <span class="flex w-full items-center gap-2">
        Tanpa agent
        {#if aktifId === null}<Check class="ml-auto size-3.5" />{/if}
      </span>
    </DropdownMenu.Item>
    {#each agents as a (a.id)}
      <DropdownMenu.Item disabled={busy} onSelect={() => void pilih(a.id)} class="flex flex-col items-start gap-0.5">
        <span class="flex w-full items-center gap-2">
          <span class={a.id === aktifId ? 'font-medium text-primary' : ''}>{a.name}</span>
          {#if a.source === 'project'}
            <span class="rounded bg-muted px-1 text-[10px] text-muted-foreground">proyek</span>
          {/if}
          {#if a.id === aktifId}<Check class="ml-auto size-3.5" />{/if}
        </span>
        {#if a.description.length > 0}
          <span class="text-xs text-muted-foreground">{a.description}</span>
        {/if}
      </DropdownMenu.Item>
    {/each}
    {#if agents.length === 0}
      <p class="px-2 py-1.5 text-xs text-muted-foreground">
        Belum ada agent. Buat berkas <code>.md</code> di folder agents.
      </p>
    {/if}
    {#if galat !== null}
      <p class="px-2 py-1.5 text-xs text-destructive">{galat}</p>
    {/if}
  </DropdownMenu.Content>
</DropdownMenu.Root>
