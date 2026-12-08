<script lang="ts">
/**
 * PluginPicker — mengaktifkan plugin deklaratif untuk sesi aktif.
 *
 * Plugin di Sentry Bot TIDAK menjalankan kode asing (beda dengan OpenCode yang
 * memuat modul JS/TS). Plugin hanya menambah instruksi dan menyatakan toolset
 * yang dibutuhkannya, sehingga aman untuk diaktifkan.
 */
import { Check, Plug } from '@lucide/svelte';

import { Button } from '$lib/components/ui/button';
import * as DropdownMenu from '$lib/components/ui/dropdown-menu';

import { apiGet, apiPost } from '../../api/client.ts';
import { chat } from '../../stores/chat.svelte.ts';

interface Plugin {
  readonly id: string;
  readonly description: string;
  readonly toolsets: readonly string[];
  readonly source: 'global' | 'project';
}

let plugins = $state<readonly Plugin[]>([]);
let aktif = $state<readonly string[]>([]);
let busy = $state(false);
let galat = $state<string | null>(null);

const label = $derived(aktif.length === 0 ? 'Plugin' : `${aktif.length} plugin`);

async function muat(): Promise<void> {
  try {
    const q = chat.activeId === null ? '' : `?session=${encodeURIComponent(chat.activeId)}`;
    const d = await apiGet<{ plugins: readonly Plugin[]; active: readonly string[] }>(
      `/api/plugins${q}`,
    );
    plugins = d.plugins;
    aktif = d.active;
  } catch {
    // biarkan kosong
  }
}

async function toggle(id: string): Promise<void> {
  if (chat.activeId === null) {
    galat = 'Buat chat dulu';
    return;
  }
  busy = true;
  galat = null;
  const baru = aktif.includes(id) ? aktif.filter((x) => x !== id) : [...aktif, id];
  try {
    await apiPost<{ pluginIds: readonly string[] }, unknown>(
      `/api/plugins/active?session=${encodeURIComponent(chat.activeId)}`,
      { pluginIds: baru },
    );
    aktif = baru;
  } catch (cause) {
    galat = cause instanceof Error ? cause.message : 'gagal mengubah plugin';
  } finally {
    busy = false;
  }
}

$effect(() => {
  void chat.activeId;
  void muat();
});
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant="outline"
        size="sm"
        class="max-w-32 gap-1.5 {aktif.length > 0 ? 'border-primary/60 text-primary' : ''}"
        aria-label="plugin: {label}"
        title="Plugin aktif untuk sesi ini"
      >
        <Plug class="size-3.5 shrink-0" />
        <span class="truncate text-xs">{busy ? '…' : label}</span>
      </Button>
    {/snippet}
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="end" class="w-72">
    <DropdownMenu.Label class="text-xs text-muted-foreground">plugin</DropdownMenu.Label>
    {#each plugins as p (p.id)}
      <DropdownMenu.Item disabled={busy} onSelect={() => void toggle(p.id)} class="flex flex-col items-start gap-0.5">
        <span class="flex w-full items-center gap-2">
          <span class={aktif.includes(p.id) ? 'font-medium text-primary' : ''}>{p.id}</span>
          {#if p.source === 'project'}
            <span class="rounded bg-muted px-1 text-[10px] text-muted-foreground">proyek</span>
          {/if}
          {#if aktif.includes(p.id)}<Check class="ml-auto size-3.5" />{/if}
        </span>
        {#if p.description.length > 0}
          <span class="text-xs text-muted-foreground">{p.description}</span>
        {/if}
        {#if p.toolsets.length > 0}
          <span class="text-[10px] text-muted-foreground">toolset: {p.toolsets.join(', ')}</span>
        {/if}
      </DropdownMenu.Item>
    {/each}
    {#if plugins.length === 0}
      <p class="px-2 py-1.5 text-xs text-muted-foreground">
        Belum ada plugin. Tambahkan <code>plugins/&lt;nama&gt;.md</code>.
      </p>
    {/if}
    {#if galat !== null}
      <p class="px-2 py-1.5 text-xs text-destructive">{galat}</p>
    {/if}
  </DropdownMenu.Content>
</DropdownMenu.Root>
