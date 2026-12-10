<script lang="ts">
import { ChevronDown, ChevronRight } from '@lucide/svelte';
import type { ActivityItem } from '@sentry-bot/shared-types';

import { Badge } from '$lib/components/ui/badge';
import { cn } from '$lib/utils';

interface Props {
  items?: readonly ActivityItem[];
}

let { items = [] }: Props = $props();

let open = $state(true);
const running = $derived(items.filter((item) => item.status === 'running').length);
</script>

{#if items.length > 0}
  <section class="flex max-h-[30vh] flex-col border-t border-border/70 bg-muted/40">
    <button
      type="button"
      class="flex items-center gap-1.5 px-4 py-1.5 text-left text-xs text-muted-foreground hover:text-foreground"
      aria-expanded={open}
      onclick={() => (open = !open)}
    >
      {#if open}
        <ChevronDown class="size-3" />
      {:else}
        <ChevronRight class="size-3" />
      {/if}
      aktivitas
      <Badge variant="outline" class="h-4 px-1.5 font-mono text-xs">{items.length}</Badge>
      {#if running > 0}
        <span class="text-primary">{running} berjalan</span>
      {/if}
    </button>

    {#if open}
      <ul class="flex flex-col gap-1 overflow-y-auto px-4 pb-2">
        {#each items as item, index (item.id + String(index))}
          <li class="flex items-baseline gap-2 text-xs text-muted-foreground">
            <span
              class={cn(
                'size-1.5 shrink-0 rounded-full bg-muted-foreground',
                item.status === 'ok' && 'bg-success',
                item.status === 'error' && 'bg-destructive',
                item.status === 'running' && 'animate-pulse bg-primary',
              )}
            ></span>
            <span class="shrink-0 font-mono text-foreground">{item.title}</span>
            {#if item.detail}
              <!-- Pola OpenCode `truncated-text` (COMPONENTS.md §8): dipotong
                   dengan ellipsis, isi penuh lewat tooltip. -->
              <code class="min-w-0 truncate" title={item.detail}>{item.detail}</code>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}
