<script lang="ts">
import { Image, Paperclip, Send, Square, TerminalSquare, X } from '@lucide/svelte';
import type { ChatAttachment } from '@sentry-bot/shared-types';
import type { Snippet } from 'svelte';
import { Button } from '$lib/components/ui/button';
import { imagesFromClipboard, uploadAttachment } from '../../api/attachments.ts';
import { chat } from '../../stores/chat.svelte.ts';
import CommandMenu from './CommandMenu.svelte';
import FileMentionMenu from './FileMentionMenu.svelte';

interface Props {
  busy?: boolean;
  placeholder?: string;
  /** Mengembalikan Promise: teks hanya dikosongkan bila pengiriman berhasil. */
  onSend?: (text: string, attachments: readonly ChatAttachment[]) => Promise<void> | void;
  onStop?: () => void;
  /** Kontrol sesi (mode agent, model, thinking) yang tampil di bawah input. */
  controls?: Snippet;
  /** Jalankan slash command (disediakan App). */
  onCommand?: (perintah: string) => void;
  /** Folder proyek sesi, dipakai untuk saran `@file`. */
  workdir?: string | null;
}

let {
  busy = false,
  placeholder = 'Kirim pesan… (paste gambar, drag & drop file)',
  onSend,
  onStop,
  controls,
  onCommand,
  workdir = null,
}: Props = $props();

let text = $state('');
let area: HTMLTextAreaElement | null = $state(null);
let fileInput: HTMLInputElement | null = $state(null);
let pending = $state<ChatAttachment[]>([]);
let uploading = $state(false);
let uploadError = $state<string | null>(null);
let dragging = $state(false);
/**
 * Mode shell: pesan diawali `!` dijalankan sebagai perintah terminal, bukan
 * dikirim ke model. Hanya penanda tampilan; eksekusinya ditangani server.
 */
const modeShell = $derived(text.startsWith('!'));

// Menu perintah muncul saat user mengetik "/" di awal.
const bukaMenu = $derived(text.startsWith('/') && !text.includes(' '));
// `@file`: tampilkan saran saat `@` adalah kata terakhir yang sedang diketik.
const mentionQuery = $derived.by(() => {
  const cocok = /(?:^|\s)@([^\s@]*)$/.exec(text);
  return cocok === null ? null : (cocok[1] ?? '');
});

/** Sisipkan path berkas ke posisi `@` yang sedang diketik. */
function sisipBerkas(path: string): void {
  text = text.replace(/@[^\s@]*$/, `@${path} `);
}

/**
 * Draft disimpan per sesi di sessionStorage supaya tidak hilang saat reload
 * atau saat berpindah sesi. Hanya teks yang disimpan: lampiran sudah ada di
 * server dan tidak boleh diduplikasi diam-diam.
 */
function draftKey(sessionId: string | null): string {
  return `sentry-bot:draft:${sessionId ?? 'none'}`;
}

function saveDraft(value: string): void {
  try {
    const key = draftKey(chat.activeId);
    if (value.length === 0) {
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(key, value);
    }
  } catch {
    // storage penuh/diblokir: draft tidak kritis, abaikan
  }
}

function readDraft(sessionId: string | null): string {
  try {
    return sessionStorage.getItem(draftKey(sessionId)) ?? '';
  } catch {
    return '';
  }
}

// Pulihkan draft setiap kali sesi aktif berganti.
let lastSession: string | null | undefined;
$effect(() => {
  const sessionId = chat.activeId;
  if (sessionId === lastSession) {
    return;
  }
  lastSession = sessionId;
  text = readDraft(sessionId);
});

async function addFiles(files: File[]): Promise<void> {
  const sessionId = chat.activeId;
  if (files.length === 0 || sessionId === null) {
    return;
  }
  uploading = true;
  uploadError = null;
  try {
    const uploaded = await Promise.all(files.map((file) => uploadAttachment(sessionId, file)));
    pending = [...pending, ...uploaded];
  } catch (cause) {
    uploadError = cause instanceof Error ? cause.message : 'gagal upload';
  } finally {
    uploading = false;
  }
}

/**
 * Kirim isi composer.
 *
 * Teks HANYA dikosongkan setelah pengiriman benar-benar diterima. Sebelumnya
 * teks dihapus segera setelah `onSend` dipanggil, sehingga kegagalan apa pun
 * (mis. server menjawab "Sesi tidak ditemukan") membuat tulisan panjang user
 * hilang tanpa bisa dipulihkan.
 */
async function submit(): Promise<void> {
  const value = text.trim();
  if ((value.length === 0 && pending.length === 0) || busy || uploading) {
    return;
  }
  try {
    await onSend?.(value, pending);
  } catch (cause) {
    // Gagal: biarkan tulisan tetap di composer, tampilkan sebabnya.
    uploadError = cause instanceof Error ? cause.message : 'gagal mengirim pesan';
    return;
  }
  // Kembalikan fokus supaya user bisa langsung mengetik lagi.
  text = '';
  saveDraft('');
  pending = [];
  uploadError = null;
  area?.focus();
}

function onKeydown(event: KeyboardEvent): void {
  // Esc mengosongkan mode shell: sama seperti `esc` di composer harness lain.
  if (event.key === 'Escape' && modeShell) {
    event.preventDefault();
    text = text.slice(1);
    saveDraft(text);
    return;
  }
  if (event.key === 'Enter' && !event.shiftKey) {
    // Cegah baris baru; kirim pesan.
    event.preventDefault();
    void submit();
  }
}

/**
 * Pasang listener keydown langsung ke elemen textarea.
 *
 * Sebelumnya `onKeydown` dikirim sebagai prop ke komponen `Textarea` vendor;
 * prop itu tidak selalu menjadi listener DOM, sehingga Enter butuh dua kali
 * (tekanan pertama hanya memasukkan baris baru). Listener langsung memastikan
 * satu tekanan sudah mengirim.
 */
function pasangArea(node: HTMLTextAreaElement): () => void {
  area = node;
  node.addEventListener('keydown', onKeydown);
  return () => node.removeEventListener('keydown', onKeydown);
}

function onPaste(event: ClipboardEvent): void {
  const images = imagesFromClipboard(event);
  if (images.length > 0) {
    event.preventDefault();
    void addFiles(images);
  }
}

function onDrop(event: DragEvent): void {
  event.preventDefault();
  event.stopPropagation();
  dragging = false;
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (files.length === 0) {
    uploadError = 'tidak ada file yang terbaca dari drop';
    return;
  }
  void addFiles(files);
}

function onFilePicked(event: Event): void {
  const input = event.currentTarget as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  void addFiles(files);
}

$effect(() => {
  if (area === null) {
    return;
  }
  area.style.height = 'auto';
  area.style.height = `${Math.min(area.scrollHeight, 200)}px`;
  saveDraft(text);
});
</script>

<!-- Bungkus: memberi jarak tepi dari jendela; kartunya sendiri yang berbingkai. -->
<div class="border-t border-border px-3 py-3">
<form
  class="relative flex flex-col overflow-hidden rounded-xl border border-input bg-card shadow-sm transition-shadow focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30 {dragging ? 'ring-2 ring-primary ring-inset' : ''}"
  aria-label="composer"
  onsubmit={(event: SubmitEvent) => {
    event.preventDefault();
    void submit();
  }}
  ondragover={(event) => {
    event.preventDefault();
    dragging = true;
  }}
  ondragleave={() => (dragging = false)}
  ondrop={onDrop}
>
  {#if pending.length > 0}
    <ul class="flex flex-wrap gap-1">
      {#each pending as item, index (item.path)}
        <li
          class="flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-xs"
        >
          <Image class="size-3" />
          <span class="max-w-48 truncate">{item.name}</span>
          <button
            type="button"
            class="text-muted-foreground hover:text-destructive"
            onclick={() => (pending = pending.filter((_, i) => i !== index))}
            aria-label="hapus lampiran {item.name}"
          >
            <X class="size-3" />
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if uploadError}
    <p class="text-xs text-destructive">{uploadError}</p>
  {/if}

  <input
    type="file"
    multiple
    hidden
    bind:this={fileInput}
    onchange={onFilePicked}
    aria-label="pilih lampiran"
  />

  {#if mentionQuery !== null}
    <FileMentionMenu query={mentionQuery} root={workdir} onPilih={sisipBerkas} />
  {/if}

  {#if bukaMenu && onCommand}
    <CommandMenu
      query={text}
      onPilih={(perintah) => {
        text = '';
        onCommand(perintah);
      }}
    />
  {/if}

  <!-- Satu kartu composer, meniru OpenCode
       (packages/app/src/composer/editor/editor.tsx):
         form.rounded-xl.bg-base.shadow-raised
           ├─ area mengetik (tanpa border sendiri)
           └─ footer h-11: kontrol kiri, aksi kanan
       Sebelumnya tiga lapis bertumpuk: kotak ketik berbingkai, baris kontrol
       mengambang, lalu baris status teknis. -->

  <!-- Mode shell tampil di atas area ketik, di dalam kartu. -->
  {#if modeShell}
    <div
      class="mx-2 mt-2 flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-600 dark:text-amber-400"
    >
      <TerminalSquare class="size-3.5" />
      <span>mode shell — perintah dijalankan langsung, tidak dikirim ke model</span>
      <span class="ml-1 rounded bg-background/60 px-1 font-mono text-[10px]">esc</span>
    </div>
  {/if}

  <!-- Area mengetik: tanpa bingkai sendiri agar menyatu dengan kartu. -->
  <div class="min-w-0 flex-1 px-3 pt-2.5">
    <!-- textarea native: listener keydown/`use` harus benar-benar terpasang
         pada elemen, hal yang tidak bisa dijamin lewat prop komponen vendor. -->
    <textarea
      use:pasangArea
      bind:value={text}
      onpaste={onPaste}
      ondrop={onDrop}
      ondragover={(event: DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        dragging = true;
      }}
      {placeholder}
      rows={1}
      aria-label="pesan"
      class="max-h-50 min-h-6 w-full resize-none border-0 bg-transparent p-0 text-[13px] leading-5 outline-none placeholder:text-muted-foreground"
    ></textarea>
  </div>

  <!-- Footer: kontrol sesi di kiri (scroll horizontal), aksi di kanan. -->
  <div class="flex h-11 shrink-0 items-center gap-1 px-2">
    <Button
      variant="ghost-faint"
      size="icon-sm"
      class="shrink-0 rounded-[6px] border-0"
      aria-label="lampirkan file"
      title="Lampirkan file"
      onclick={() => fileInput?.click()}
      disabled={uploading}
    >
      <Paperclip class="size-3.5" />
    </Button>
    {#if controls}
      <div
        class="no-scrollbar flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto overscroll-x-contain"
      >
        {@render controls()}
      </div>
    {/if}
    <div class="flex shrink-0 items-center">
      {#if busy}
        <Button variant="destructive" size="control" class="gap-1.5" onclick={() => onStop?.()}>
          <Square class="size-3 fill-current" />
          Hentikan
        </Button>
      {:else}
        <Button
          type="submit"
          size="control"
          class="gap-1.5"
          title="Enter kirim · Shift+Enter baris baru · ! jalankan perintah · / perintah · @ berkas"
          disabled={uploading || (text.trim().length === 0 && pending.length === 0)}
        >
          <Send class="size-3.5" />
          {uploading ? '…' : 'Kirim'}
        </Button>
      {/if}
    </div>
  </div>
</form>
</div>
