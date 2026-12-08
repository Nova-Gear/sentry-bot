<script lang="ts">
/**
 * NewChatDialog — pilih folder kerja sebelum/saat membuat chat baru.
 *
 * Sebelumnya user harus membuat chat dulu, lalu mengganti folder lewat picker
 * terpisah di header. Sekarang satu alur: tekan "Chat baru", pilih folder
 * (opsional), lalu mulai. Folder terakhir dipakai sebagai saran.
 */
import { FolderOpen } from '@lucide/svelte';

import { Button } from '$lib/components/ui/button';
import * as Dialog from '$lib/components/ui/dialog';
import { Input } from '$lib/components/ui/input';
import { Label } from '$lib/components/ui/label';

import { apiPost } from '../../api/client.ts';
import FolderPicker from './FolderPicker.svelte';
import { appConfig, refreshConfig } from '../../stores/app-config.svelte.ts';
import { startNewChat } from '../../stores/chat.svelte.ts';

interface Props {
  open?: boolean;
  onDone?: () => void;
}

let { open = $bindable(false), onDone }: Props = $props();

let path = $state('');
let busy = $state(false);
let error = $state<string | null>(null);

const saran = $derived(path.trim().length === 0 ? (appConfig.value?.workdir ?? '') : path.trim());

/**
 * Buat chat dengan folder default aplikasi.
 *
 * Dulu ini membuat chat tanpa `workdir`, sehingga agent jatuh ke folder home.
 * Sekarang folder default disimpan eksplisit ke sesi.
 */
async function mulaiDefault(): Promise<void> {
  const bawaan = appConfig.value?.workdir ?? '';
  if (bawaan.length === 0) {
    error = 'Folder default belum diset. Pilih folder dulu.';
    return;
  }
  path = bawaan;
  await mulai();
}

/** Buat chat, opsional menetapkan folder kerja, lalu tutup. */
async function mulai(): Promise<void> {
  busy = true;
  error = null;
  try {
    await startNewChat();
    {
      // SELALU tetapkan folder. Sebelumnya folder hanya dipasang bila user
      // menekan tombol tertentu, sehingga chat bisa lahir tanpa folder
      // (`workdir: null`) lalu agent jatuh ke folder home.
      if (saran.length === 0) {
        throw new Error('Pilih folder proyek terlebih dahulu');
      }
      const sesiId = await aktifTerbaru();
      if (sesiId === null) {
        throw new Error('Gagal mendapatkan chat yang baru dibuat');
      }
      // `create: true` membuat folder bila belum ada. Galat TIDAK boleh ditelan:
      // dulu kegagalan set folder disembunyikan sehingga chat tetap dibuat tanpa
      // folder dan agent menulis ke folder home.
      await apiPost<{ path: string; create: boolean }, { workdir: string }>(
        `/api/workdir?session=${encodeURIComponent(sesiId)}`,
        { path: saran, create: true },
      );
      await refreshConfig();
    }
    open = false;
    onDone?.();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal membuat chat';
  } finally {
    busy = false;
  }
}

/** Ambil id sesi aktif setelah startNewChat. */
async function aktifTerbaru(): Promise<string | null> {
  try {
    const res = await fetch('/api/sessions', { headers: { Accept: 'application/json' } });
    const body = (await res.json()) as { ok: boolean; data?: { activeId: string | null } };
    return body.ok && body.data ? body.data.activeId : null;
  } catch {
    return null;
  }
}
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="overflow-hidden sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>Chat baru</Dialog.Title>
      <Dialog.Description>
        Pilih folder kerja (proyek) untuk chat ini. Agent, terminal, dan panel file
        akan bekerja relatif terhadap folder tersebut.
      </Dialog.Description>
    </Dialog.Header>

    <div class="flex min-w-0 flex-col gap-2 overflow-hidden py-2">
      <Label class="text-sm">Folder proyek</Label>
      <!-- Pilih dengan klik; pengguna awam tidak perlu mengetik path. -->
      <FolderPicker bind:value={path} />
      {#if path.length > 0}
        <p class="min-w-0 break-all text-xs text-muted-foreground">Dipilih: <span class="font-mono">{path}</span></p>
      {/if}
      {#if error}
        <p class="text-xs text-destructive">{error}</p>
      {/if}
    </div>

    <Dialog.Footer class="flex justify-between gap-2">
      <Button variant="ghost" size="sm" disabled={busy} onclick={() => (open = false)}>
        Batal
      </Button>
      <div class="flex gap-2">
        <Button variant="outline" size="sm" disabled={busy} onclick={() => void mulaiDefault()}>
          Pakai default
        </Button>
        <Button size="sm" disabled={busy} onclick={() => void mulai()}>
          {busy ? 'Membuat…' : 'Mulai'}
        </Button>
      </div>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
