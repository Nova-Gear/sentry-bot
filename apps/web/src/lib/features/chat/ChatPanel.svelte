<script lang="ts">
import type { ActivityItem, ChatMessage } from '@sentry-bot/shared-types';
import MarkdownView from './MarkdownView.svelte';
import { cn } from '$lib/utils';

interface Props {
  messages?: readonly ChatMessage[];
  busy?: boolean;
  emptyHint?: string;
  /** Aktivitas turn berjalan; dipakai untuk status "sedang menjalankan …". */
  activity?: readonly ActivityItem[];
}

let {
  messages = [],
  busy = false,
  emptyHint = 'mulai percakapan baru',
  activity = [],
}: Props = $props();

let viewport: HTMLDivElement | undefined = $state();
let pinnedToBottom = true;

function onScroll(): void {
  if (viewport === undefined) {
    return;
  }
  const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
  pinnedToBottom = distance < 80;
}

// Ikuti pesan baru hanya bila user sedang di bawah (tidak mengganggu pembacaan).
$effect(() => {
  const signature = messages.map((message) => {
    const block = message.blocks[0];
    return block?.type === 'text' ? block.text.length : 0;
  });
  void signature;
  if (pinnedToBottom && viewport !== undefined) {
    viewport.scrollTop = viewport.scrollHeight;
  }
});
</script>

<section
  class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
  bind:this={viewport}
  {onScroll}
  aria-live="polite"
  tabindex="0"
>
  {#if messages.length === 0}
    <p class="m-auto text-sm text-muted-foreground">{emptyHint}</p>
  {:else}
    {#each messages as message (message.id)}
      {@const hasVisibleBlock = message.blocks.some(
        (block) => block.type !== 'text' || block.text.trim().length > 0,
      )}
      {#if message.role === 'system'}
        <!-- Ringkasan auto-compact. Dulu dirender seperti jawaban biasa, sehingga
             terbaca sebagai balasan panjang dengan format berbeda dan terasa
             "campur". Sekarang ditandai jelas sebagai ringkasan konteks. -->
        <details class="rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-sm">
          <summary class="cursor-pointer select-none text-xs font-medium text-muted-foreground">
            Ringkasan percakapan sebelumnya
          </summary>
          <div class="mt-2 text-muted-foreground">
            <MarkdownView text={message.blocks
              .filter((b) => b.type === 'text')
              .map((b) => (b.type === 'text' ? b.text : ''))
              .join('')
              .replace(/^\s*Ringkasan percakapan sebelumnya\s*:?\s*/i, '')} />
          </div>
        </details>
      {:else if hasVisibleBlock}
        <article
          class={cn(
            'max-w-[72ch] rounded-lg bg-card px-4 py-2 break-words',
            message.role === 'user' && 'self-end bg-secondary',
          )}
        >
          {#if message.reasoning !== undefined && message.reasoning.length > 0}
            <!-- Proses berpikir model: hanya muncul bila mesin mengirimkannya. -->
            <details class="mb-2 rounded-md border border-border/60 bg-background/40 px-2 py-1">
              <summary class="cursor-pointer select-none text-xs text-muted-foreground">
                Proses berpikir
              </summary>
              <pre class="mt-1 whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground"
                >{message.reasoning}</pre
              >
            </details>
          {/if}
          {#each message.blocks as block, index (index)}
            {#if block.type === 'text'}
              {#if block.text.trim().length > 0}
                <!-- Model membalas dengan markdown; dirender agar tebal, daftar,
                     dan kode inline terbaca, bukan tampil sebagai karakter mentah. -->
                <MarkdownView text={block.text} />
              {/if}
            {:else if block.type === 'code'}
              <pre class="mt-2 overflow-x-auto rounded-md bg-background p-2 font-mono text-xs"><code
                  >{block.code}</code
                ></pre>
            {:else}
              <img class="max-w-full rounded-md" src={block.dataUri} alt={block.alt} loading="lazy" />
            {/if}
          {/each}
        </article>
      {/if}
    {/each}
    {#if busy}
      <!-- Status proses, bukan teks jawaban. Sebelumnya label ini selalu
           "mengetik…" walau model belum mengirim satu kata pun (4+ detik
           membaca konteks) atau sudah pindah ke pemanggilan tool. -->
      <p class="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
        <span class="inline-block size-1.5 animate-pulse rounded-full bg-primary"></span>
        {#if activity.some((item) => item.status === 'running')}
          {activity.find((item) => item.status === 'running')?.title ?? 'menjalankan alat'}…
        {:else}
          sedang berpikir…
        {/if}
      </p>
    {/if}
  {/if}
</section>
