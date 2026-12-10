<script lang="ts">
/**
 * Menu ringkas untuk toolbar sempit: persona, model, dan tingkat thinking
 * digabung ke satu tombol agar header tidak meluber di jendela kecil.
 * Hanya tampil di bawah breakpoint `md` (lihat App.svelte).
 */
import { ChevronDown } from '@lucide/svelte';
import type { ModelInfo, ThinkingLevel } from '@sentry-bot/shared-types';
import { onMount } from 'svelte';

import { Button } from '$lib/components/ui/button';
import * as DropdownMenu from '$lib/components/ui/dropdown-menu';

import { apiGet, apiPost } from '../../api/client.ts';
import { refreshConfig } from '../../stores/app-config.svelte.ts';

interface ThinkingPayload {
  readonly active: ThinkingLevel;
  readonly levels: readonly ThinkingLevel[];
}

const THINKING_LABELS: Record<ThinkingLevel, string> = {
  none: 'off',
  minimal: 'min',
  low: 'low',
  medium: 'med',
  high: 'high',
  xhigh: 'max',
};

let models = $state<ModelInfo | null>(null);
let thinking = $state<ThinkingPayload | null>(null);
let busy = $state(false);

async function load(): Promise<void> {
  try {
    const [m, t] = await Promise.all([
      apiGet<ModelInfo>('/api/models'),
      apiGet<ThinkingPayload>('/api/thinking'),
    ]);
    models = m;
    thinking = t;
  } catch {
    // biarkan kosong; tombol tetap bisa dibuka
  }
}

async function chooseModel(provider: string, model: string): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await apiPost('/api/models', { provider, model });
    await load();
    await refreshConfig();
  } finally {
    busy = false;
  }
}

async function chooseThinking(level: ThinkingLevel): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await apiPost('/api/thinking', { level });
    await load();
    await refreshConfig();
  } finally {
    busy = false;
  }
}

onMount(() => {
  void load();
});

const modelLabel = $derived(
  models?.presets.find((p) => p.isActive)?.label ?? models?.active.model ?? 'model',
);
const thinkingLabel = $derived(thinking ? THINKING_LABELS[thinking.active] : '…');
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <Button {...props} variant="ghost" size="sm" class="min-w-0 max-w-40 shrink-0 gap-1.5 text-muted-foreground" aria-label={`pengaturan model: ${modelLabel}`}>
        <span class="truncate text-xs">{modelLabel}</span>
        <ChevronDown class="size-3 shrink-0 opacity-60" />
      </Button>
    {/snippet}
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="end" class="w-64">
    <DropdownMenu.Label class="text-xs text-muted-foreground">Model</DropdownMenu.Label>
    {#each models?.presets ?? [] as preset (preset.provider + preset.model)}
      <DropdownMenu.Item
        disabled={busy}
        onSelect={() => void chooseModel(preset.provider, preset.model)}
        class={preset.isActive ? 'text-primary' : ''}
      >
        <span class="flex-1">{preset.label}</span>
      </DropdownMenu.Item>
    {/each}

    <DropdownMenu.Separator />
    <DropdownMenu.Label class="text-xs text-muted-foreground">Thinking</DropdownMenu.Label>
    {#each thinking?.levels ?? [] as level (level)}
      <DropdownMenu.Item
        disabled={busy}
        onSelect={() => void chooseThinking(level)}
        class={level === thinking?.active ? 'text-primary' : ''}
      >
        {THINKING_LABELS[level]}
      </DropdownMenu.Item>
    {/each}
  </DropdownMenu.Content>
</DropdownMenu.Root>
