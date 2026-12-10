<script lang="ts">
import { ChevronDown } from '@lucide/svelte';
import type { ModelInfo } from '@sentry-bot/shared-types';
import { onMount } from 'svelte';
import { Button } from '$lib/components/ui/button';
import * as DropdownMenu from '$lib/components/ui/dropdown-menu';

import { apiGet, apiPost } from '../../api/client.ts';
import { refreshConfig } from '../../stores/app-config.svelte.ts';

let info = $state<ModelInfo | null>(null);
let switching = $state(false);
let error = $state<string | null>(null);

async function load(): Promise<void> {
  try {
    info = await apiGet<ModelInfo>('/api/models');
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal memuat model';
  }
}

async function choose(provider: string, model: string): Promise<void> {
  if (switching) return;
  switching = true;
  error = null;
  try {
    await apiPost<{ provider: string; model: string }, { restarted: boolean }>('/api/models', {
      provider,
      model,
    });
    await load();
    await refreshConfig();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal ganti model';
  } finally {
    switching = false;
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
        {info?.active.model ?? 'model'}
        <ChevronDown class="size-3 opacity-60" />
      </Button>
    {/snippet}
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="end" class="w-60">
    <DropdownMenu.Label class="text-xs text-muted-foreground">Model</DropdownMenu.Label>

    {#each info?.presets ?? [] as preset (preset.provider + preset.model)}
      <DropdownMenu.Item
        disabled={switching}
        onSelect={() => void choose(preset.provider, preset.model)}
        class={preset.isActive ? 'text-primary' : ''}
      >
        <span class="flex-1">{preset.label}</span>
        <span class="font-mono text-xs text-muted-foreground">{preset.provider}</span>
      </DropdownMenu.Item>
    {/each}

    {#if switching}
      <p class="px-2 py-1.5 text-xs text-muted-foreground">mengganti model…</p>
    {/if}
    {#if error}
      <p class="px-2 py-1.5 text-xs text-destructive">{error}</p>
    {/if}
  </DropdownMenu.Content>
</DropdownMenu.Root>
