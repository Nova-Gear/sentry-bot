<script lang="ts">
/**
 * WorktreePanel — kelola worktree git dari folder proyek sesi.
 *
 * Worktree memungkinkan agent bekerja pada salinan terpisah dari repositori yang
 * sama (cabang sendiri), sehingga perubahan tidak mengotori checkout utama.
 */
import { GitBranch, Plus, Trash2 } from '@lucide/svelte';

import { Badge } from '$lib/components/ui/badge';
import { Button } from '$lib/components/ui/button';
import ConfirmDialog from '$lib/components/ui/confirm-dialog/confirm-dialog.svelte';
import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';
import { Input } from '$lib/components/ui/input';
import { Label } from '$lib/components/ui/label';

import { apiGet, apiPost, apiDelete } from '../../api/client.ts';
import { chat } from '../../stores/chat.svelte.ts';

interface Worktree {
  readonly path: string;
  readonly branch: string;
  readonly commit: string;
}

let repo = $state<string | null>(null);
let daftar = $state<readonly Worktree[]>([]);
let nama = $state('');
let busy = $state(false);
let galat = $state<string | null>(null);

async function muat(): Promise<void> {
  if (chat.activeId === null) {
    repo = null;
    daftar = [];
    return;
  }
  try {
    const d = await apiGet<{ repo: string | null; worktrees: readonly Worktree[] }>(
      `/api/worktree?session=${encodeURIComponent(chat.activeId)}`,
    );
    repo = d.repo;
    daftar = d.worktrees;
  } catch {
    repo = null;
    daftar = [];
  }
}

async function buat(): Promise<void> {
  if (chat.activeId === null || nama.trim().length === 0) return;
  busy = true;
  galat = null;
  try {
    await apiPost<{ nama: string }, unknown>(
      `/api/worktree?session=${encodeURIComponent(chat.activeId)}`,
      { nama: nama.trim() },
    );
    nama = '';
    await muat();
  } catch (cause) {
    galat = cause instanceof Error ? cause.message : 'gagal membuat worktree';
  } finally {
    busy = false;
  }
}

/** Target konfirmasi; dialog aplikasi menggantikan confirm() bawaan browser. */
let hapusTarget = $state<string | null>(null);

function hapus(cabang: string): void {
  if (chat.activeId === null) return;
  hapusTarget = cabang;
}

async function jalankanHapus(cabang: string): Promise<void> {
  busy = true;
  try {
    await apiDelete(
      `/api/worktree?session=${encodeURIComponent(chat.activeId)}&nama=${encodeURIComponent(cabang)}`,
    );
    await muat();
  } catch (cause) {
    galat = cause instanceof Error ? cause.message : 'gagal menghapus';
  } finally {
    busy = false;
  }
}

$effect(() => {
  void chat.activeId;
  void muat();
});
</script>

<Card>
  <CardHeader>
    <div class="flex items-center justify-between">
      <CardTitle class="flex items-center gap-2 text-base font-semibold">
        <GitBranch class="size-4 text-muted-foreground" />
        Worktree
      </CardTitle>
      <Badge variant={repo === null ? 'outline' : 'default'} class={repo === null ? '' : 'bg-success/15 text-success'}>
        {repo === null ? 'bukan repo git' : 'repo terdeteksi'}
      </Badge>
    </div>
  </CardHeader>

  <CardContent class="flex flex-col gap-2">
    {#if repo === null}
      <p class="text-xs text-muted-foreground">
        Folder proyek chat ini bukan repositori git, jadi worktree tidak tersedia.
      </p>
    {:else}
      <p class="font-mono text-xs text-muted-foreground">repo: {repo}</p>

      <ul class="flex flex-col gap-1">
        {#each daftar as w (w.path)}
          <li class="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2 py-1">
            <div class="min-w-0">
              <p class="truncate text-xs font-medium">{w.branch}</p>
              <p class="truncate font-mono text-[11px] text-muted-foreground">{w.path}</p>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <Badge variant="outline" class="font-mono">{w.commit}</Badge>
              {#if w.path !== repo}
                <Button
                  variant="ghost"
                  size="icon"
                  class="size-7 text-muted-foreground hover:text-destructive"
                  aria-label="hapus worktree {w.branch}"
                  disabled={busy}
                  onclick={() => void hapus(w.branch)}
                >
                  <Trash2 class="size-3.5" />
                </Button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>

      <div class="flex items-end gap-2">
        <div class="flex flex-1 flex-col gap-1">
          <Label for="wt-nama" class="text-xs">Nama worktree baru</Label>
          <Input id="wt-nama" bind:value={nama} placeholder="mis. fitur-login" class="h-8 text-xs" />
        </div>
        <Button size="sm" disabled={busy || nama.trim().length === 0} onclick={() => void buat()}>
          <Plus class="size-3.5" />
          Buat
        </Button>
      </div>
      <p class="text-xs text-muted-foreground">
        Worktree dibuat di folder data aplikasi dengan cabang baru, sehingga checkout utama tidak tersentuh.
      </p>
    {/if}

    {#if galat !== null}
      <p class="text-xs text-destructive">{galat}</p>
    {/if}
  </CardContent>
</Card>
<ConfirmDialog
  open={hapusTarget !== null}
  judul="Hapus worktree?"
  pesan={hapusTarget === null ? '' : `Worktree "${hapusTarget}" akan dihapus dari folder ini.`}
  labelKonfirmasi="Hapus"
  onKonfirmasi={() => {
    const c = hapusTarget;
    hapusTarget = null;
    if (c !== null) void jalankanHapus(c);
  }}
  onBatal={() => (hapusTarget = null)}
/>
