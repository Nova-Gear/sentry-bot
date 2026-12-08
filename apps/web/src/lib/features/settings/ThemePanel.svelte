<script lang="ts">
/** Pemilih tema: terang, gelap, atau ikut sistem. */
import { Monitor, Moon, Sun } from '@lucide/svelte';
import { mode, setMode } from 'mode-watcher';

import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';
import { cn } from '$lib/utils';

const options = [
  { value: 'light', label: 'terang', icon: Sun },
  { value: 'dark', label: 'gelap', icon: Moon },
  { value: 'system', label: 'sistem', icon: Monitor },
] as const;
</script>

<Card>
  <CardHeader>
    <CardTitle class="flex items-center gap-2">
      <Sun class="size-4 text-muted-foreground" />
      Tema
    </CardTitle>
  </CardHeader>
  <CardContent>
    <div class="flex gap-1.5" role="group" aria-label="pilih tema">
      {#each options as option (option.value)}
        <button
          type="button"
          class={cn(
            'flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs transition-colors hover:bg-muted',
            mode.current === option.value && 'bg-muted font-medium text-foreground',
          )}
          aria-pressed={mode.current === option.value}
          onclick={() => setMode(option.value)}
        >
          <option.icon class="size-3.5" />
          {option.label}
        </button>
      {/each}
    </div>
  </CardContent>
</Card>
