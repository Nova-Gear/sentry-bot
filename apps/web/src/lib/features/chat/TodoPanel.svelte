<script lang="ts">
/**
 * TodoPanel — daftar tugas yang disusun agent (tool `todo_list`).
 *
 * Ditampilkan di atas composer agar user melihat rencana multi-langkah dan
 * progresnya, seperti panel todo di harness lain.
 */
import { Check, Circle, Loader2, X } from '@lucide/svelte';

import { chat } from '../../stores/chat.svelte.ts';

const todos = $derived(chat.todos);
const selesai = $derived(todos.filter((t) => t.status === 'completed').length);
</script>

{#if todos.length > 0}
  <div class="mx-4 mb-1 rounded-md border border-border/60 bg-muted/20 px-3 py-1.5">
    <div class="flex items-center justify-between">
      <p class="text-xs font-medium">Todo</p>
      <p class="text-xs text-muted-foreground">{selesai}/{todos.length} selesai</p>
    </div>
    <ul class="mt-1 flex flex-col gap-0.5">
      {#each todos as item (item.id)}
        <li class="flex items-center gap-1.5 text-xs">
          {#if item.status === 'completed'}
            <Check class="size-3.5 shrink-0 text-success" />
            <span class="truncate text-muted-foreground line-through">{item.content}</span>
          {:else if item.status === 'in_progress'}
            <Loader2 class="size-3.5 shrink-0 animate-spin text-primary" />
            <span class="truncate">{item.content}</span>
          {:else if item.status === 'cancelled'}
            <X class="size-3.5 shrink-0 text-destructive" />
            <span class="truncate text-muted-foreground line-through">{item.content}</span>
          {:else}
            <Circle class="size-3.5 shrink-0 text-muted-foreground" />
            <span class="truncate">{item.content}</span>
          {/if}
        </li>
      {/each}
    </ul>
  </div>
{/if}
