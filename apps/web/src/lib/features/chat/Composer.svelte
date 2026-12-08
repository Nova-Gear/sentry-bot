<script lang="ts">
import { Image, Paperclip, Send, Square, X } from '@lucide/svelte';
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
  onSend?: (text: string, attachments: readonly ChatAttachment[]) => void;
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

function submit(): void {
  const value = text.trim();
  if ((value.length === 0 && pending.length === 0) || busy || uploading) {
    return;
  }
  onSend?.(value, pending);
  text = '';
  saveDraft('');
  pending = [];
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey) {
    // Cegah baris baru; kirim pesan.
    event.preventDefault();
    submit();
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

<form
  class="relative flex flex-col gap-2 border-t border-border p-4 {dragging ? 'ring-2 ring-primary ring-inset' : ''}"
  aria-label="composer"
  onsubmit={(event: SubmitEvent) => {
    event.preventDefault();
    submit();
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

  <div class="flex items-end gap-2">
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
      class="max-h-50 min-h-10 w-full flex-1 resize-none rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 placeholder:text-muted-foreground"
    ></textarea>

    {#if busy}
      <Button variant="destructive" class="gap-1.5" onclick={() => onStop?.()}>
        <Square class="size-3.5 fill-current" />
        Hentikan
      </Button>
    {:else}
      <Button
        type="submit"
        class="gap-1.5"
        onclick={submit}
        disabled={uploading || (text.trim().length === 0 && pending.length === 0)}
      >
        <Send class="size-3.5" />
        {uploading ? '…' : 'Kirim'}
      </Button>
    {/if}
  </div>

  <!-- Baris kontrol di bawah input (pola harness: kontrol sesi dekat tempat
       mengetik, bukan di header). -->
  {#if controls}
    <div class="flex flex-wrap items-center gap-1.5">
      <Button
        variant="ghost"
        size="icon"
        class="size-7 shrink-0 text-muted-foreground"
        aria-label="lampirkan file"
        title="Lampirkan file"
        onclick={() => fileInput?.click()}
        disabled={uploading}
      >
        <Paperclip class="size-3.5" />
      </Button>
      {@render controls()}
    </div>
  {/if}
</form>
