<script lang="ts">
  /**
   * MarkdownView — merender jawaban model.
   *
   * Parsing dilakukan `marked` (versi sama dengan OpenCode), lalu token dipetakan
   * menjadi elemen Svelte. Tidak ada `{@html}`: isi jawaban tidak pernah menjadi
   * HTML sehingga HTML mentah dan tautan `javascript:` tidak bisa dieksekusi.
   */
  import {
    parseMarkdown,
    parseMarkdownInline,
    rapikanStreaming,
    type InlineSpan,
  } from './markdown.ts';

  interface Props {
    text: string;
  }

  let { text }: Props = $props();

  // Saat streaming, penanda yang belum ditutup (`**bera`) dipotong agar tidak
  // tampil mentah sesaat. Lexer `marked` menangani sisanya.
  const blocks = $derived(parseMarkdown(rapikanStreaming(text)));
</script>

{#snippet inline(spans: readonly InlineSpan[])}
  {#each spans as span, si (si)}
    {#if span.kind === 'bold'}
      <strong class="font-semibold text-foreground">{span.text}</strong>
    {:else if span.kind === 'italic'}
      <em>{span.text}</em>
    {:else if span.kind === 'strike'}
      <s>{span.text}</s>
    {:else if span.kind === 'code'}
      <code class="rounded bg-background/70 px-1 py-0.5 font-mono text-[0.9em]">{span.text}</code>
    {:else if span.kind === 'link'}
      <a class="text-primary underline underline-offset-2" href={span.href} target="_blank" rel="noreferrer noopener"
        >{span.text}</a
      >
    {:else}{span.text}{/if}
  {/each}
{/snippet}

{#snippet butir(teks: string, depth: number)}
  <li style="margin-left: {depth * 1.25}rem" class="pl-1 leading-relaxed whitespace-pre-wrap">
    {@render inline(parseMarkdownInline(teks))}
  </li>
{/snippet}

<!-- Blok dirender sebagai div agar tidak bersarang di dalam <p> ChatPanel. -->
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
    {:else if block.kind === 'table'}
      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-sm">
          <thead>
            <tr>
              {#each block.head as sel, hi (hi)}
                <th class="border border-border/60 px-2 py-1 text-left font-semibold">{sel}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each block.rows as baris, ri (ri)}
              <tr>
                {#each baris as sel, ci (ci)}
                  <td class="border border-border/60 px-2 py-1">{sel}</td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else if block.kind === 'quote'}
      <blockquote class="border-l-2 border-border pl-3 text-muted-foreground">
        {@render inline(block.spans)}
      </blockquote>
    {:else}
      <hr class="border-border/60" />
    {/if}
  {/each}
</div>
