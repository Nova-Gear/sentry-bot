<script lang="ts">
import { ChevronDown, Trash2, UserRound } from '@lucide/svelte';
import { onMount } from 'svelte';
import { toast } from 'svelte-sonner';
import { Button } from '$lib/components/ui/button';
import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
import { Input } from '$lib/components/ui/input';
import { Label } from '$lib/components/ui/label';
import { Textarea } from '$lib/components/ui/textarea';
import { cn } from '$lib/utils';

import { apiGet, apiPost } from '../../api/client.ts';
import { chat } from '../../stores/chat.svelte.ts';

interface Persona {
  readonly id: string;
  readonly name: string;
  readonly instructions: string;
}

interface Props {
  /** Varian ringkas untuk toolbar sempit: tanpa chevron, lebar dibatasi. */
  compact?: boolean;
}

let { compact = false }: Props = $props();

let personas = $state<readonly Persona[]>([]);
let activeId = $state<string | null>(null);
/** Persona yang dipakai otomatis oleh chat baru (dari /api/config). */
let defaultId = $state<string | null>(null);
let name = $state('');
let instructions = $state('');
let busy = $state(false);
let error = $state<string | null>(null);
let fileInput = $state<HTMLInputElement | null>(null);
/** Nama file yang diimpor; null = sedang mengetik manual. */
let importedFile = $state<string | null>(null);

/** Baca file .md/.txt dan isi ke instruksi + nama persona (dari nama file). */
async function importFile(event: Event): Promise<void> {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    instructions = await file.text();
    importedFile = file.name;
    if (name.trim().length === 0) {
      name = file.name.replace(/\.(md|txt)$/i, '');
    }
    error = null;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal membaca file';
  }
}

const activeName = $derived(personas.find((p) => p.id === activeId)?.name ?? null);

async function loadList(): Promise<void> {
  personas = (await apiGet<{ personas: readonly Persona[] }>('/api/personas')).personas;
}

async function loadDefault(): Promise<void> {
  const cfg = await apiGet<{ defaultPersonaId?: string | null }>('/api/config');
  defaultId = cfg.defaultPersonaId ?? null;
}

async function loadActive(): Promise<void> {
  const sessionId = chat.activeId;
  if (sessionId === null) {
    activeId = null;
    return;
  }
  const detail = await apiGet<{ personaId?: string }>(
    `/api/session?id=${encodeURIComponent(sessionId)}`,
  );
  activeId = detail.personaId ?? null;
}

/**
 * Pilih persona untuk sesi ini **dan** jadikan default untuk chat berikutnya.
 *
 * Sebelumnya pilihan hanya berlaku pada sesi aktif; chat baru (atau setelah
 * pindah folder proyek) kembali tanpa persona. Sekarang persona yang dipilih
 * ikut disimpan sebagai default.
 */
async function choose(personaId: string | null): Promise<void> {
  if (busy) return;
  busy = true;
  error = null;
  try {
    // 1) Simpan sebagai default agar chat baru mewarisinya.
    await apiPost<{ personaId: string | null }, unknown>('/api/personas/default', {
      personaId,
    });
    // 2) Terapkan juga ke sesi yang sedang dibuka (bila ada).
    const sessionId = chat.activeId;
    if (sessionId !== null) {
      await apiPost<{ personaId: string | null }, { personaId: string | null }>(
        `/api/personas/active?session=${encodeURIComponent(sessionId)}`,
        { personaId },
      );
    }
    activeId = personaId;
    defaultId = personaId;
    const label = personas.find((p) => p.id === personaId)?.name ?? 'tanpa persona';
    toast.success(`Persona ${label} dipakai untuk chat baru`);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal memilih persona';
  } finally {
    busy = false;
  }
}

async function create(): Promise<void> {
  if (busy) return;
  busy = true;
  error = null;
  try {
    await apiPost<{ name: string; instructions: string }, { personas: readonly Persona[] }>(
      '/api/personas',
      { name, instructions },
    );
    name = '';
    instructions = '';
    importedFile = null;
    await loadList();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal membuat persona';
  } finally {
    busy = false;
  }
}

async function remove(id: string): Promise<void> {
  busy = true;
  try {
    const res = await fetch(`/api/personas?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const body = (await res.json()) as { ok: boolean; error?: string };
    if (!body.ok) throw new Error(body.error ?? 'gagal menghapus');
    if (activeId === id) activeId = null;
    await loadList();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal menghapus';
  } finally {
    busy = false;
  }
}

onMount(() => {
  void Promise.all([loadList(), loadDefault(), loadActive()]).catch(() => undefined);
});

let lastSession: string | null = null;
$effect(() => {
  const sessionId = chat.activeId;
  if (sessionId === lastSession) return;
  lastSession = sessionId;
  void loadActive().catch(() => undefined);
});
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      {#if compact}
        <Button {...props} variant="outline" size="sm" class="max-w-28 gap-1.5" aria-label="persona aktif">
          <UserRound class="size-3.5 opacity-70" />
          <span class="truncate text-xs">{activeName ?? 'persona'}</span>
        </Button>
      {:else}
        <Button {...props} variant="outline" size="sm" class="max-w-40 gap-1.5">
          <UserRound class="size-3.5 opacity-70" />
          <span class="truncate text-xs">{activeName ?? 'persona'}</span>
          <ChevronDown class="size-3 opacity-60" />
        </Button>
      {/if}
    {/snippet}
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="end" class="w-72">
    <DropdownMenu.Label class="text-xs text-muted-foreground">Persona</DropdownMenu.Label>

    <DropdownMenu.Item disabled={busy} onSelect={() => void choose(null)}>
      <span class={activeId === null ? 'text-primary' : ''}>Tanpa persona</span>
    </DropdownMenu.Item>

    {#each personas as persona (persona.id)}
      <DropdownMenu.Item
        disabled={busy}
        onSelect={() => void choose(persona.id)}
        class="justify-between"
      >
        <span class="flex min-w-0 items-center gap-1.5">
          <span class={cn('truncate', activeId === persona.id && 'text-primary')}>{persona.name}</span>
          {#if defaultId === persona.id}
            <span class="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground">default</span>
          {/if}
        </span>
        <button
          type="button"
          class="text-muted-foreground hover:text-destructive"
          aria-label="hapus persona {persona.name}"
          onclick={(e) => {
            e.stopPropagation();
            void remove(persona.id);
          }}
        >
          <Trash2 class="size-3.5" />
        </button>
      </DropdownMenu.Item>
    {/each}

    <DropdownMenu.Separator />

    {#if error !== null}
      <p class="px-2 text-xs text-destructive">{error}</p>
    {/if}

    <div class="flex flex-col gap-1.5 p-2">
      <Label for="persona-name" class="text-xs">Nama persona</Label>
      <Input id="persona-name" bind:value={name} placeholder="Mis. Asisten ringkas" class="h-8" />
      <Label for="persona-inst" class="text-xs">Instruksi</Label>
      {#if importedFile !== null}
        <!-- Hasil impor ditampilkan sebagai RINGKASAN, bukan isi penuh: file like
             SOUL.md bisa puluhan ribu karakter dan membuat panel tak terbaca. -->
        <div class="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2 py-1.5">
          <div class="min-w-0">
            <p class="truncate text-xs font-medium">{importedFile}</p>
            <p class="text-xs text-muted-foreground">
              {instructions.length.toLocaleString('id-ID')} karakter diimpor
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            class="h-6 shrink-0 px-2 text-xs"
            onclick={() => {
              instructions = '';
              importedFile = null;
            }}
          >
            hapus
          </Button>
        </div>
        <Button variant="link" size="sm" class="h-6 self-start px-0 text-xs" onclick={() => fileInput?.click()}>
          ganti file
        </Button>
      {:else}
        <Textarea
          id="persona-inst"
          bind:value={instructions}
          placeholder="Gaya menjawab, peran, batasan…"
          rows={3}
          class="max-h-24 text-xs"
        />
        <input
          type="file"
          accept=".md,.txt"
          class="hidden"
          bind:this={fileInput}
          onchange={importFile}
        />
        <Button variant="outline" size="sm" disabled={busy} onclick={() => fileInput?.click()}>
          Impor dari file .md
        </Button>
      {/if}
      <Button
        size="sm"
        disabled={busy || name.trim().length === 0 || instructions.trim().length === 0}
        onclick={() => void create()}
      >
        buat persona
      </Button>
      {#if error}
        <p class="text-xs text-destructive">{error}</p>
      {/if}
    </div>
  </DropdownMenu.Content>
</DropdownMenu.Root>
