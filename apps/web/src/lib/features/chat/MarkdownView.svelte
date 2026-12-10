<script lang="ts">
  /**
   * MarkdownView — merender markdown jawaban model sebagai elemen sungguhan.
   *
   * Sebelumnya teks tampil polos sehingga `**tebal**` dan `- butir` terlihat
   * sebagai karakter mentah. Semua elemen di sini dirender Svelte (bukan HTML
   * string), jadi isi jawaban tidak pernah dieksekusi sebagai HTML.
   */
  import { parseInline, parseMarkdown, rapikanStreaming, type InlineSpan } from './markdown.ts';

  interface Props {
    text: string;
  }

  let { text }: Props = $props();

  // Selama streaming, sintaks yang belum lengkap (mis. `**bera`) dipotong agar
  // bintang mentah tidak tampil sekilas lalu berubah.
  const blocks = $derived(parseMarkdown(rapikanStreaming(text)));
</script>

{#snippet butir(teks: string, depth: number)}
  <li style="margin-left: {depth * 1.25}rem" class="pl-1 leading-relaxed whitespace-pre-wrap">
    {@render inline(parseInline(teks))}
  </li>
{/snippet}

{#snippet inline(spans: readonly InlineSpan[])}
  {#each spans as span, si (si)}
    {#if span.kind === 'bold'}
      <strong class="font-semibold text-foreground">{span.text}</strong>
    {:else if span.kind === 'italic'}
      <em>{span.text}</em>
    {:else if span.kind === 'code'}
      <code class="rounded bg-background/70 px-1 py-0.5 font-mono text-[0.9em]">{span.text}</code>
    {:else if span.kind === 'link'}
      <a class="text-primary underline underline-offset-2" href={span.href} target="_blank" rel="noreferrer noopener"
        >{span.text}</a
      >
    {:else}{span.text}{/if}
  {/each}
{/snippet}

<!-- Blok dirender sebagai div, bukan p, agar tidak bersarang di dalam <p> ChatPanel. -->
<div class="flex flex-col gap-2 whitespace-normal [&>p.font-semibold]:mt-2 [&>p.text-base]:mt-2">
  {#each blocks as block, bi (bi)}
    {#if block.kind === 'paragraph'}
      <p class="whitespace-pre-wrap">{@render inline(block.spans)}</p>
    {:else if block.kind === 'heading'}
      <p
        class={block.level === 1
          ? 'mt-1 whitespace-pre-wrap text-base font-semibold text-foreground'
          : block.level === 2
            ? 'mt-1 whitespace-pre-wrap text-sm font-semibold text-foreground'
            : 'mt-1 whitespace-pre-wrap text-sm font-medium text-foreground'}
      >
        {@render inline(block.spans)}
      </p>
    {:else if block.kind === 'list'}
      {#if block.ordered}
        <ol class="list-decimal space-y-1 pl-5">
          {#each block.items as item, ii (ii)}
            {@render butir(item.text, item.depth)}
          {/each}
        </ol>
      {:else}
        <ul class="list-disc space-y-1 pl-5">
          {#each block.items as item, ii (ii)}
            {@render butir(item.text, item.depth)}
          {/each}
        </ul>
      {/if}
    {:else if block.kind === 'code'}
      <pre class="overflow-x-auto rounded-md bg-background p-2 font-mono text-xs"><code>{block.text}</code></pre>
    {:else if block.kind === 'quote'}
      <blockquote class="border-l-2 border-border pl-3 text-muted-foreground">
        {@render inline(block.spans)}
      </blockquote>
    {:else}
      <hr class="border-border/60" />
    {/if}
  {/each}
</div>
