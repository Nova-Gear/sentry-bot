<script lang="ts">
import { ChevronDown } from '@lucide/svelte';
import type { ThinkingLevel } from '@sentry-bot/shared-types';
import { onMount } from 'svelte';
import { Button } from '$lib/components/ui/button';
import * as DropdownMenu from '$lib/components/ui/dropdown-menu';

import { apiGet, apiPost } from '../../api/client.ts';
import { refreshConfig } from '../../stores/app-config.svelte.ts';

interface ThinkingPayload {
  readonly active: ThinkingLevel;
  readonly levels: readonly ThinkingLevel[];
}

const LABELS: Record<ThinkingLevel, string> = {
  none: 'off',
  minimal: 'min',
  low: 'low',
  medium: 'med',
  high: 'high',
  xhigh: 'max',
};

let data = $state<ThinkingPayload | null>(null);
let saving = $state(false);
let error = $state<string | null>(null);

async function load(): Promise<void> {
  try {
    data = await apiGet<ThinkingPayload>('/api/thinking');
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal memuat level';
  }
}

async function choose(level: ThinkingLevel): Promise<void> {
  if (saving) return;
  saving = true;
  error = null;
  try {
    // Respons kini seragam { active, levels } (sama dengan GET).
    await apiPost<{ level: ThinkingLevel }, ThinkingPayload>('/api/thinking', {
      level,
    });
    await load();
    await refreshConfig();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal menyimpan level';
  } finally {
    saving = false;
  }
}

onMount(() => {
  void load();
});
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <Button {...props} variant="ghost" size="sm" class="shrink-0 gap-1.5 font-mono text-xs text-muted-foreground">
        ~{data ? LABELS[data.active] : '…'}
        <ChevronDown class="size-3 opacity-60" />
      </Button>
    {/snippet}
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="end" class="w-32">
    <DropdownMenu.Label class="text-xs text-muted-foreground">Thinking</DropdownMenu.Label>
    {#each data?.levels ?? [] as level (level)}
      <DropdownMenu.Item
        disabled={saving}
        onSelect={() => void choose(level)}
        class={level === data?.active ? 'text-primary' : ''}
      >
        {LABELS[level]}
      </DropdownMenu.Item>
    {/each}
    {#if error}
      <p class="px-2 py-1.5 text-xs text-destructive">{error}</p>
    {/if}
  </DropdownMenu.Content>
</DropdownMenu.Root>
