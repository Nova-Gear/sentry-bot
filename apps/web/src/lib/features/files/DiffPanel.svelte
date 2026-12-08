<script lang="ts">
import { X } from '@lucide/svelte';
import { Badge } from '$lib/components/ui/badge';
import { Button } from '$lib/components/ui/button';
import { apiGet } from '../../api/client.ts';
import { chat } from '../../stores/chat.svelte.ts';

interface DiffLine {
  readonly kind: 'equal' | 'add' | 'remove';
  readonly text: string;
  readonly oldLine: number | null;
  readonly newLine: number | null;
}

interface DiffPayload {
  readonly path: string;
  readonly lines: readonly DiffLine[];
  readonly stats: { readonly added: number; readonly removed: number };
  readonly baseline: boolean;
}

interface Props {
  path?: string;
  onClose?: () => void;
}

let { path = '', onClose }: Props = $props();

let result = $state<DiffPayload | null>(null);
let error = $state<string | null>(null);

$effect(() => {
  const sessionId = chat.activeId;
  if (sessionId === null) return;
  void (async () => {
    try {
      result = await apiGet<DiffPayload>(
        `/api/diff?session=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(path)}`,
      );
      error = null;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'gagal memuat diff';
    }
  })();
});
</script>

<section class="flex max-h-[240px] flex-col border-t border-border/70 bg-muted/20">
  <header class="flex items-center gap-2 border-b border-border/70 px-3 py-1.5">
    <span class="flex-1 truncate font-mono text-xs text-muted-foreground">{path}</span>
    {#if result}
      <Badge variant="outline" class="font-mono text-xs text-success">+{result.stats.added}</Badge>
      <Badge variant="outline" class="font-mono text-xs text-destructive">−{result.stats.removed}</Badge>
    {/if}
    <Button
      variant="ghost"
      size="icon"
      class="size-6"
      aria-label="tutup diff"
      onclick={() => onClose?.()}
    >
      <X class="size-3.5" />
    </Button>
  </header>

  {#if error}
    <p class="px-3 py-2 text-xs text-destructive">{error}</p>
  {:else if result}
    <!-- Region bisa di-scroll: harus fokus-able agar pengguna keyboard dapat
         menggulir diff (axe: scrollable-region-focusable). -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <pre
      tabindex="0"
      aria-label="diff {path}"
      class="flex-1 overflow-auto px-3 py-2 font-mono text-xs whitespace-pre focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{#each result.lines as line, index (index)}<span
        class={line.kind === 'add' ? 'text-success' : line.kind === 'remove' ? 'text-destructive' : ''}
        >{line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '} {line.text}
</span>{/each}</pre>
  {/if}
</section>
