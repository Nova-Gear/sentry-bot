<script lang="ts">
/**
 * CommandMenu — daftar slash command (pola harness: ketik "/" untuk membuka).
 *
 * Hanya memuat perintah yang benar-benar berfungsi di backend, agar tidak
 * menampilkan menu yang menjanjikan hal yang belum ada.
 */
import { Command, Cpu, FileText, Plus, Redo2, RotateCcw, Undo2 } from '@lucide/svelte';

interface Props {
  /** Teks yang sedang diketik di composer (diawali "/"). */
  query: string;
  onPilih: (perintah: string) => void;
}

let { query, onPilih }: Props = $props();

const DAFTAR = [
  { nama: '/new', ket: 'Mulai chat baru', icon: Plus },
  { nama: '/compact', ket: 'Ringkas percakapan jadi satu pesan', icon: FileText },
  { nama: '/models', ket: 'Pilih model', icon: Cpu },
  { nama: '/undo', ket: 'Batalkan pesan terakhir', icon: Undo2 },
  { nama: '/redo', ket: 'Kembalikan yang dibatalkan', icon: Redo2 },
  { nama: '/clear', ket: 'Kosongkan isi kotak pesan', icon: RotateCcw },
  { nama: '/help', ket: 'Tampilkan daftar perintah', icon: Command },
] as const;

const hasil = $derived(
  query.startsWith('/')
    ? DAFTAR.filter((d) => d.nama.startsWith(query.trim().toLowerCase()))
    : DAFTAR,
);
</script>

{#if hasil.length > 0}
  <div
    class="absolute bottom-full left-0 z-20 mb-1 w-72 overflow-hidden rounded-lg border border-border bg-popover shadow-md"
    role="listbox"
    aria-label="perintah"
  >
    {#each hasil as item (item.nama)}
      <button
        type="button"
        class="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm hover:bg-muted"
        role="option"
        aria-selected="false"
        onmousedown={(e) => {
          e.preventDefault();
          onPilih(item.nama);
        }}
      >
        <item.icon class="size-3.5 shrink-0 text-muted-foreground" />
        <span class="font-mono">{item.nama}</span>
        <span class="truncate text-xs text-muted-foreground">{item.ket}</span>
      </button>
    {/each}
  </div>
{/if}
