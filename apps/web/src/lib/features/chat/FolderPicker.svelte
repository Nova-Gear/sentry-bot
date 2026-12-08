<script lang="ts">
/**
 * FolderPicker — memilih folder dengan klik, bukan mengetik path.
 *
 * Pengguna awam tidak hafal path seperti `/Users/nama/Documents/proyek`. Panel
 * ini langsung menampilkan folder yang benar-benar ada (tanpa label karangan),
 * navigasi naik/turun, dan pembuatan folder baru.
 */
import { Folder, FolderPlus, ChevronLeft } from '@lucide/svelte';

import { Button } from '$lib/components/ui/button';
import { Input } from '$lib/components/ui/input';

interface Props {
  /** Path terpilih (dua arah). */
  value?: string;
  onPilih?: (path: string) => void;
}

let { value = $bindable(''), onPilih }: Props = $props();

interface Entry {
  readonly name: string;
  readonly path: string;
}

let lokasi = $state<string | null>(null);
let induk = $state<string | null>(null);
let entri = $state<readonly Entry[]>([]);
let memuat = $state(false);
let galat = $state<string | null>(null);
let modeBaru = $state(false);
let namaBaru = $state('');

async function buka(path: string | null): Promise<void> {
  memuat = true;
  galat = null;
  try {
    const url = path === null ? '/api/folders' : `/api/folders?path=${encodeURIComponent(path)}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = (await res.json()) as {
      ok: boolean;
      data?: {
        path: string | null;
        parent: string | null;
        entries: readonly Entry[];
        error?: string;
      };
    };
    if (!body.ok || !body.data) throw new Error('Folder tidak bisa dibaca');
    lokasi = body.data.path;
    induk = body.data.parent;
    entri = body.data.entries;
    if (body.data.error !== undefined) galat = body.data.error;
  } catch (cause) {
    galat = cause instanceof Error ? cause.message : 'Folder tidak bisa dibaca';
  } finally {
    memuat = false;
  }
}

async function buatFolder(): Promise<void> {
  if (namaBaru.trim().length === 0 || lokasi === null) return;
  try {
    const res = await fetch('/api/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ parent: lokasi, name: namaBaru.trim() }),
    });
    const body = (await res.json()) as { ok: boolean; data?: { ok: boolean; path?: string; error?: string } };
    if (!body.ok || !body.data?.ok) throw new Error(body.data?.error ?? 'Gagal membuat folder');
    namaBaru = '';
    modeBaru = false;
    await buka(lokasi);
  } catch (cause) {
    galat = cause instanceof Error ? cause.message : 'Gagal membuat folder';
  }
}

function pakai(): void {
  if (lokasi === null) return;
  value = lokasi;
  onPilih?.(lokasi);
}

$effect(() => {
  if (lokasi === null) void buka(null);
});
</script>

<div class="flex flex-col gap-2 rounded-md border border-border/60 p-2">
  <div class="flex min-w-0 items-center gap-1">
    <Button
      variant="ghost"
      size="icon"
      class="size-6 shrink-0"
      aria-label="folder induk"
      disabled={induk === null || memuat}
      onclick={() => void buka(induk)}
    >
      <ChevronLeft class="size-3.5" />
    </Button>
    <p class="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={lokasi ?? ''}
    >
      {lokasi ?? 'Memuat…'}
    </p>
    <Button
      variant="ghost"
      size="icon"
      class="size-6 shrink-0"
      aria-label="buat folder baru"
      disabled={lokasi === null}
      onclick={() => (modeBaru = !modeBaru)}
    >
      <FolderPlus class="size-3.5" />
    </Button>
  </div>

  {#if modeBaru}
    <div class="flex gap-1">
      <Input bind:value={namaBaru} placeholder="Nama folder baru" class="h-7 text-xs" />
      <Button size="sm" class="h-7 px-2 text-xs" onclick={() => void buatFolder()}>Buat</Button>
    </div>
  {/if}

  <div class="max-h-40 overflow-y-auto rounded border border-border/50">
    {#if memuat}
      <p class="px-2 py-1.5 text-xs text-muted-foreground">Memuat…</p>
    {:else if entri.length === 0}
      <p class="px-2 py-1.5 text-xs text-muted-foreground">Tidak ada sub-folder.</p>
    {:else}
      {#each entri as item (item.path)}
        <button
          type="button"
          class="flex w-full items-center gap-1.5 px-2 py-1 text-left text-xs hover:bg-muted"
          onclick={() => void buka(item.path)}
        >
          <Folder class="size-3.5 shrink-0 text-muted-foreground" />
          <span class="min-w-0 truncate">{item.name}</span>
        </button>
      {/each}
    {/if}
  </div>

  {#if galat}
    <p class="text-xs text-destructive">{galat}</p>
  {/if}

  <Button size="sm" disabled={lokasi === null} onclick={pakai}>
    Pakai folder ini
  </Button>
</div>
