<script lang="ts">
/**
 * FileMentionMenu — saran berkas saat user mengetik `@` di composer.
 *
 * Menyisipkan path relatif ke pesan, sama seperti `@file` di harness lain,
 * supaya agent tahu berkas mana yang dimaksud tanpa user menghafal path.
 */
import { FileText } from '@lucide/svelte';

interface Props {
  /** Teks setelah `@` untuk memfilter. */
  query: string;
  /** Folder proyek sesi (batas pencarian). */
  root: string | null;
  onPilih: (path: string) => void;
}

let { query, root, onPilih }: Props = $props();

interface Hit {
  readonly path: string;
  readonly name: string;
}

let hasil = $state<readonly Hit[]>([]);
let memuat = $state(false);

$effect(() => {
  const kata = query;
  const batas = root;
  if (batas === null) {
    hasil = [];
    return;
  }
  let batal = false;
  memuat = true;
  void (async () => {
    try {
      const res = await fetch(
        `/api/files/search?root=${encodeURIComponent(batas)}&q=${encodeURIComponent(kata)}`,
        { headers: { Accept: 'application/json' } },
      );
      const body = (await res.json()) as { ok: boolean; data?: { files: readonly Hit[] } };
      if (!batal) hasil = body.ok && body.data ? body.data.files : [];
    } catch {
      if (!batal) hasil = [];
    } finally {
      if (!batal) memuat = false;
    }
  })();
  return () => {
    batal = true;
  };
});
</script>

{#if root !== null && (memuat || hasil.length > 0)}
  <div
    class="absolute bottom-full left-0 z-20 mb-1 w-80 overflow-hidden rounded-lg border border-border bg-popover shadow-md"
    role="listbox"
    aria-label="berkas"
  >
    {#if memuat && hasil.length === 0}
      <p class="px-2.5 py-1.5 text-xs text-muted-foreground">Mencari…</p>
    {:else}
      {#each hasil as f (f.path)}
        <button
          type="button"
          class="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-muted"
          role="option"
          aria-selected="false"
          onmousedown={(e) => {
            e.preventDefault();
            onPilih(f.path);
          }}
        >
          <FileText class="size-3.5 shrink-0 text-muted-foreground" />
          <span class="truncate font-mono">{f.path}</span>
        </button>
      {/each}
    {/if}
  </div>
{/if}
