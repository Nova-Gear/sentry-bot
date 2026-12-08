<script lang="ts">
import { Save, X } from '@lucide/svelte';

import { Badge } from '$lib/components/ui/badge';
import { Button } from '$lib/components/ui/button';
import { Textarea } from '$lib/components/ui/textarea';

import { apiGet, apiPost } from '../../api/client.ts';
import { chat } from '../../stores/chat.svelte.ts';

interface FilePayload {
  readonly kind: 'file';
  readonly file: { readonly path: string; readonly content: string; readonly truncated: boolean };
  readonly mtime: number;
}

interface Props {
  path?: string;
  onClose?: () => void;
  onSaved?: () => void;
}

let { path = '', onClose, onSaved }: Props = $props();

let content = $state('');
let original = $state('');
let mtime = $state(0);
let truncated = $state(false);
let loading = $state(true);
let saving = $state(false);
let error = $state<string | null>(null);

const dirty = $derived(content !== original);

async function load(target = path): Promise<void> {
  loading = true;
  error = null;
  try {
    const payload = await apiGet<FilePayload>(`/api/files?path=${encodeURIComponent(target)}`);
    content = payload.file.content;
    original = payload.file.content;
    mtime = payload.mtime;
    truncated = payload.file.truncated;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal memuat file';
  } finally {
    loading = false;
  }
}

async function save(): Promise<void> {
  if (saving || truncated) return;
  saving = true;
  error = null;
  try {
    const result = await apiPost<
      { path: string; content: string; expectedMtime: number },
      { mtime: number }
    >('/api/files', { path, content, expectedMtime: mtime });
    mtime = result.mtime;
    original = content;
    onSaved?.();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal menyimpan';
  } finally {
    saving = false;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    void save();
  }
}

$effect(() => {
  if (path.length > 0) void load(path);
});
</script>

<section class="flex max-h-[340px] flex-col border-t border-border/70">
  <header class="flex items-center gap-2 border-b border-border/70 bg-muted/30 px-3 py-1.5">
    <span class="flex-1 truncate font-mono text-xs text-muted-foreground">{path}</span>

    {#if truncated}
      <Badge variant="outline" class="text-xs text-primary">read-only</Badge>
    {:else if dirty}
      <Badge variant="outline" class="text-xs text-primary">Belum disimpan</Badge>
    {/if}

    <Button
      size="sm"
      variant="secondary"
      class="h-7 gap-1.5 text-xs"
      disabled={!dirty || saving || truncated}
      onclick={() => void save()}
    >
      <Save class="size-3.5" />
      {saving ? 'Menyimpan…' : 'simpan'}
    </Button>
    <Button
      variant="ghost"
      size="icon"
      class="size-6"
      aria-label="tutup editor"
      onclick={() => onClose?.()}
    >
      <X class="size-3.5" />
    </Button>
  </header>

  {#if error}
    <p class="px-3 py-2 text-xs text-destructive">{error}</p>
  {/if}

  {#if loading}
    <p class="px-3 py-2 text-xs text-muted-foreground">memuat…</p>
  {:else if chat.activeId}
    <Textarea
      bind:value={content}
      onkeydown={onKeydown}
      spellcheck="false"
      readonly={truncated}
      aria-label="isi file"
      class="min-h-48 resize-y rounded-none border-0 bg-transparent font-mono text-xs focus-visible:ring-0"
    />
  {:else}
    <p class="px-3 py-2 text-xs text-muted-foreground">
      pilih sesi dulu agar workdir diketahui
    </p>
  {/if}
</section>
