<script lang="ts">
import type { ActivityItem, ChatMessage } from '@sentry-bot/shared-types';
import { Check, Copy, Paperclip } from '@lucide/svelte';
import { Button } from '$lib/components/ui/button';
import MarkdownView from './MarkdownView.svelte';
import { cn } from '$lib/utils';

interface Props {
  messages?: readonly ChatMessage[];
  busy?: boolean;
  emptyHint?: string;
  /** Aktivitas turn berjalan; dipakai untuk status "sedang menjalankan …". */
  activity?: readonly ActivityItem[];
  /** Buka berkas lampiran di panel editor (dipanggil saat nama berkas diklik). */
  onOpenFile?: (path: string) => void;
}

let {
  messages = [],
  busy = false,
  emptyHint = 'mulai percakapan baru',
  activity = [],
  onOpenFile,
}: Props = $props();

let viewport: HTMLDivElement | undefined = $state();
/** Pesan yang teksnya baru disalin (untuk umpan balik ikon centang). */
let pesanTersalin = $state<string | null>(null);

/** Teks datar satu pesan: gabungan seluruh blok teks (kode ikut apa adanya). */
function teksPesan(message: ChatMessage): string {
  return message.blocks
    .map((b) => (b.type === 'text' ? b.text : b.type === 'code' ? b.code : ''))
    .join('\n')
    .trim();
}

async function salinPesan(message: ChatMessage): Promise<void> {
  try {
    await navigator.clipboard.writeText(teksPesan(message));
    pesanTersalin = message.id;
    setTimeout(() => {
      if (pesanTersalin === message.id) pesanTersalin = null;
    }, 1500);
  } catch {
    pesanTersalin = null;
  }
}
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
  class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-4"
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
      {#if hasVisibleBlock}
        <!-- Grup: tombol salin muncul saat hover, tanpa menggeser tata letak. -->
        <div class="group/msg relative flex flex-col">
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
            {:else if block.type === 'image'}
              <img class="max-w-full rounded-md" src={block.dataUri} alt={block.alt} loading="lazy" />
            {:else if block.type === 'file'}
              <!-- Berkas lampiran: sebelumnya hanya teks "[lampiran: nama]" yang
                   tidak bisa diklik. Sekarang membuka berkas di panel editor. -->
              <button
                type="button"
                class="mt-1 flex w-full items-center gap-2 rounded-md border border-border/60 bg-background/60 px-2 py-1.5 text-left text-xs hover:bg-muted"
                title={block.path}
                onclick={() => onOpenFile?.(block.path)}
              >
                <Paperclip class="size-3.5 shrink-0 text-muted-foreground" />
                <span class="truncate font-medium">{block.name}</span>
                <span class="ml-auto shrink-0 text-muted-foreground">buka</span>
              </button>
            {/if}
          {/each}
        </article>
        <Button
          variant="ghost-faint"
          size="icon-copy"
          class="absolute top-1 {message.role === 'user' ? 'end-1' : 'start-1'} opacity-0 transition-opacity group-hover/msg:opacity-100 focus-visible:opacity-100"
          aria-label={pesanTersalin === message.id ? 'tersalin' : 'salin pesan'}
          title={pesanTersalin === message.id ? 'tersalin' : 'Salin pesan'}
          onclick={() => void salinPesan(message)}
        >
          {#if pesanTersalin === message.id}
            <Check class="size-3.5 text-success" />
          {:else}
            <Copy class="size-3.5" />
          {/if}
        </Button>
        </div>
      {/if}
    {/each}
    {#if busy}
      <!-- Status proses, bukan teks jawaban. Sebelumnya label ini selalu
           "mengetik…" walau model belum mengirim satu kata pun (4+ detik
           membaca konteks) atau sudah pindah ke pemanggilan tool. -->
      <!-- Pola OpenCode `text-shimmer` (typography/text-shimmer.css):
           sapuan gradien bergerak, bukan titik berdenyut. -->
      <p class="flex items-center gap-2 text-[13px] leading-5" aria-live="polite">
        <span class="inline-block size-1.5 rounded-full bg-primary"></span>
        <span class="text-shimmer">
          {#if activity.some((item) => item.status === 'running')}
            {activity.find((item) => item.status === 'running')?.title ?? 'menjalankan alat'}…
          {:else}
            sedang berpikir…
          {/if}
        </span>
      </p>
    {/if}
  {/if}
</section>
