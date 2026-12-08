<script lang="ts">
import { ChevronLeft, FileText, Folder, X } from '@lucide/svelte';
import { onMount, untrack } from 'svelte';

import { Button } from '$lib/components/ui/button';
import { ScrollArea } from '$lib/components/ui/scroll-area';
import { Skeleton } from '$lib/components/ui/skeleton';

import { apiGet } from '../../api/client.ts';
import { chat } from '../../stores/chat.svelte.ts';

interface DirEntry {
  readonly name: string;
  readonly path: string;
  readonly kind: 'file' | 'dir';
  readonly size: number;
  readonly modifiedAt: number;
}

interface DirPayload {
  readonly kind: 'dir';
  readonly root: string;
  readonly entries: readonly DirEntry[];
}

interface Props {
  onOpenFile?: (path: string) => void;
  onClose?: () => void;
  refreshKey?: number;
}

let { onOpenFile, onClose, refreshKey = 0 }: Props = $props();

let currentPath = $state('');
let entries = $state<readonly DirEntry[]>([]);
let root = $state('');
let loading = $state(false);
let error = $state<string | null>(null);

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function parentOf(path: string): string {
  if (path.length === 0) return '';
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path;
  const index = trimmed.lastIndexOf('/');
  return index === -1 ? '' : trimmed.slice(0, index + 1);
}

async function browse(path: string): Promise<void> {
  loading = true;
  error = null;
  try {
    const payload = await apiGet<DirPayload>(`/api/files?path=${encodeURIComponent(path)}`);
    entries = payload.entries;
    root = payload.root;
    currentPath = path;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal membaca folder';
  } finally {
    loading = false;
  }
}

function openEntry(entry: DirEntry): void {
  if (entry.kind === 'dir') {
    void browse(entry.path.endsWith('/') ? entry.path : `${entry.path}/`);
    return;
  }
  onOpenFile?.(entry.path);
}

onMount(() => {
  void browse('');
});

let lastKey = '';
$effect(() => {
  const key = `${chat.activeId ?? '-'}:${refreshKey}`;
  if (key === lastKey) return;
  lastKey = key;
  void browse(untrack(() => currentPath));
});

const label = $derived(
  currentPath.length === 0
    ? (root.split('/').pop() ?? '/')
    : (currentPath.split('/').filter(Boolean).pop() ?? ''),
);
</script>

<section class="flex max-h-[320px] flex-col border-t border-border/70 bg-muted/30">
  <header class="flex items-center gap-2 border-b border-border/70 px-3 py-1.5">
    <Button
      variant="ghost"
      size="icon"
      class="size-6"
      aria-label="naik satu folder"
      disabled={currentPath.length === 0}
      onclick={() => void browse(parentOf(currentPath))}
    >
      <ChevronLeft class="size-3.5" />
    </Button>
    <span class="font-mono text-xs text-muted-foreground">{label}</span>
    <span class="flex-1"></span>
    <Button
      variant="ghost"
      size="icon"
      class="size-6"
      aria-label="tutup file browser"
      onclick={() => onClose?.()}
    >
      <X class="size-3.5" />
    </Button>
  </header>

  {#if error}
    <p class="px-3 py-2 text-xs text-destructive">{error}</p>
  {:else if loading}
    <div class="flex flex-col gap-1.5 p-3">
      <Skeleton class="h-4 w-2/3" />
      <Skeleton class="h-4 w-1/2" />
      <Skeleton class="h-4 w-3/5" />
    </div>
  {:else if entries.length === 0}
    <p class="px-3 py-2 text-xs text-muted-foreground">Folder kosong</p>
  {:else}
    <ScrollArea class="min-h-0 flex-1">
      <ul class="flex flex-col py-1">
        {#each entries as entry (entry.path)}
          <li>
            <button
              type="button"
              class="flex w-full items-center gap-2 px-3 py-1 text-left text-xs hover:bg-accent"
              onclick={() => openEntry(entry)}
            >
              {#if entry.kind === 'dir'}
                <Folder class="size-3.5 shrink-0 text-ring" />
              {:else}
                <FileText class="size-3.5 shrink-0 text-muted-foreground" />
              {/if}
              <span class="flex-1 truncate font-mono {entry.kind === 'dir' ? 'text-foreground' : 'text-muted-foreground'}">
                {entry.name}
              </span>
              {#if entry.kind === 'file'}
                <span class="font-mono text-xs text-muted-foreground/70">
                  {formatSize(entry.size)}
                </span>
              {/if}
            </button>
          </li>
        {/each}
      </ul>
    </ScrollArea>
  {/if}
</section>
