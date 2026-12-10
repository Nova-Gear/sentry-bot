<script lang="ts">
/**
 * Sidebar riwayat chat.
 *
 * Dua perilaku penting:
 *  1. Setiap item punya tombol hapus (muncul saat hover), memanggil DELETE
 *     /api/session?id=… yang sudah tersedia di backend.
 *  2. Chat dikelompokkan per folder kerja (workdir) supaya "project" terlihat,
 *     sama seperti harness lain. Sesi tanpa workdir masuk grup "tanpa folder".
 */
import { Folder, FolderTree, MessageSquare, Pin, Plus, TerminalSquare, Trash2 } from '@lucide/svelte';
import type { SessionSummary } from '@sentry-bot/shared-types';
import { Button } from '$lib/components/ui/button';
import ConfirmDialog from '$lib/components/ui/confirm-dialog/confirm-dialog.svelte';
import * as Sidebar from '$lib/components/ui/sidebar';

interface Props {
  sessions?: readonly SessionSummary[];
  activeId?: string | null;
  /** Workdir default (dipakai bila sesi tidak menyimpan workdir sendiri). */
  defaultWorkdir?: string;
  onNew?: () => void;
  onSelect?: (id: string) => void;
  onDelete?: (id: string) => void;
  /** Pin/unpin sesi (milik hermes, bukan penanda lokal). */
  onPin?: (id: string, pinned: boolean) => void;
  /** Buka panel file workspace (dipindah dari header agar header ringkas). */
  onOpenFiles?: () => void;
  /** Buka panel terminal. */
  onOpenTerminal?: () => void;
}

let {
  sessions = [],
  activeId = null,
  defaultWorkdir,
  onNew,
  onSelect,
  onDelete,
  onPin,
  onOpenFiles,
  onOpenTerminal,
}: Props = $props();

interface Grup {
  readonly key: string;
  readonly label: string;
  readonly sessions: readonly SessionSummary[];
}

/** Nama folder ringkas dari path absolut. */
function namaFolder(path: string): string {
  const bagian = path.split('/').filter(Boolean);
  return bagian.length === 0 ? path : bagian[bagian.length - 1];
}

/** Kelompokkan sesi per workdir; grup terbesar & terbaru lebih dulu. */
const grup = $derived.by((): readonly Grup[] => {
  const peta = new Map<string, SessionSummary[]>();
  for (const session of sessions) {
    const wd =
      session.workdir !== undefined && session.workdir.length > 0
        ? session.workdir
        : (defaultWorkdir ?? '');
    const key = wd.length === 0 ? '' : wd;
    const daftar = peta.get(key);
    if (daftar === undefined) {
      peta.set(key, [session]);
    } else {
      daftar.push(session);
    }
  }
  return [...peta.entries()]
    .map(([key, daftar]) => ({
      key,
      label: key.length === 0 ? 'tanpa folder' : namaFolder(key),
      sessions: daftar,
    }))
    .sort((a, b) => {
      if (a.key === b.key) return 0;
      if (a.key === '') return 1;
      if (b.key === '') return -1;
      const terbaruA = Math.max(...a.sessions.map((s) => s.updatedAt));
      const terbaruB = Math.max(...b.sessions.map((s) => s.updatedAt));
      return terbaruB - terbaruA;
    });
});

/** Grup yang dilipat (default: semua terbuka). */
let tertutup = $state<Record<string, boolean>>({});

/**
 * Waktu ringkas untuk lapis kedua baris sesi (LAYOUT.md §2 `time`):
 * hari ini → jam, kemarin → "kemarin", lain → tanggal.
 */
function waktuRingkas(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const samaHari = d.toDateString() === now.toDateString();
  if (samaHari) {
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }
  const kemarin = new Date(now);
  kemarin.setDate(now.getDate() - 1);
  if (d.toDateString() === kemarin.toDateString()) return 'kemarin';
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}

function toggle(key: string): void {
  tertutup = { ...tertutup, [key]: !tertutup[key] };
}

/** Hapus chat setelah dikonfirmasi lewat dialog aplikasi (bukan dialog browser). */
let hapusTarget = $state<{ id: string; judul: string } | null>(null);

function hapus(id: string, judul: string): void {
  hapusTarget = { id, judul };
}
</script>

<Sidebar.Root collapsible="offcanvas">
  <Sidebar.Header>
    <Button class="w-full justify-start gap-2" size="sm" onclick={() => onNew?.()}>
      <Plus class="size-4" />
      Chat baru
    </Button>
  </Sidebar.Header>

  <Sidebar.Content>
    <!-- Alat kerja: file & terminal adalah alat, bukan pengaturan sesi, jadi
         diletakkan di sidebar (pola VSCode/Cursor) bukan di header chat. -->
    <Sidebar.Group>
      <Sidebar.GroupLabel class="text-sm font-semibold">Alat</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu class="gap-1">
          <Sidebar.MenuItem>
            <Sidebar.MenuButton onclick={() => onOpenFiles?.()} tooltipContent="File workspace">
              <FolderTree class="size-4 shrink-0" />
              <span class="truncate">File workspace</span>
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
          <Sidebar.MenuItem>
            <Sidebar.MenuButton onclick={() => onOpenTerminal?.()} tooltipContent="Terminal">
              <TerminalSquare class="size-4 shrink-0" />
              <span class="truncate">Terminal</span>
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>

    <nav aria-label="riwayat chat">
      <Sidebar.Group>
        <Sidebar.GroupLabel class="text-sm font-semibold">Riwayat</Sidebar.GroupLabel>
        <Sidebar.GroupContent>
          {#if sessions.length === 0}
            <p class="px-2 py-1.5 text-xs text-sidebar-foreground/60">Belum ada sesi</p>
          {:else}
            {#each grup as g (g.key)}
              <div class="mb-1">
                <button
                  type="button"
                  class="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs font-medium text-sidebar-foreground/60 hover:text-sidebar-foreground"
                  aria-expanded={!tertutup[g.key]}
                  onclick={() => toggle(g.key)}
                  title={g.key.length === 0 ? 'sesi tanpa folder kerja' : g.key}
                >
                  <Folder class="size-3 shrink-0" />
                  <span class="truncate">{g.label}</span>
                  <span class="shrink-0 opacity-50">({g.sessions.length})</span>
                </button>

                {#if !tertutup[g.key]}
                  <Sidebar.Menu class="gap-1">
                    {#each g.sessions as session (session.id)}
                      <Sidebar.MenuItem>
                        <Sidebar.MenuButton
                          isActive={session.id === activeId}
                          onclick={() => onSelect?.(session.id)}
                          tooltipContent={session.title}
                          class={session.id === activeId
                            ? 'relative font-semibold after:absolute after:inset-y-1.5 after:left-0 after:w-0.5 after:rounded-full after:bg-primary'
                            : ''}
                        >
                          <MessageSquare class="size-4 shrink-0" />
                          <!-- Dua lapis mengikuti LAYOUT.md §2:
                               line1 = judul, line2 = waktu + model. -->
                          <span class="flex min-w-0 flex-col">
                            <span class="truncate">{session.title}</span>
                            <span class="flex min-w-0 items-center gap-1.5 text-[11px] font-normal text-muted-foreground">
                              <span class="shrink-0">{waktuRingkas(session.updatedAt)}</span>
                              {#if session.model}
                                <span class="opacity-40">·</span>
                                <span class="truncate">{session.model}</span>
                              {/if}
                            </span>
                          </span>
                        </Sidebar.MenuButton>
                        <!-- Tombol hapus: sembunyi sampai item di-hover/di-fokus. -->
                        <!-- showOnHover: tanpa ini tombol hapus SELALU tampil dan
                             menimpa judul chat. Sidebar.MenuButton sudah menyediakan
                             pr-8 untuk ruangnya saat muncul. -->
                        <Sidebar.MenuAction
                          showOnHover
                          class="end-6 {session.pinned ? 'text-primary' : 'hover:text-foreground'}"
                          onclick={(e) => {
                            e.stopPropagation();
                            onPin?.(session.id, !session.pinned);
                          }}
                          aria-label={session.pinned ? `lepas pin ${session.title}` : `pin ${session.title}`}
                        >
                          <Pin class="size-3.5" />
                        </Sidebar.MenuAction>
                        <Sidebar.MenuAction
                          showOnHover
                          onclick={(e) => {
                            e.stopPropagation();
                            void hapus(session.id, session.title);
                          }}
                          aria-label="hapus chat {session.title}"
                          class="hover:text-destructive"
                        >
                          <Trash2 class="size-3.5" />
                        </Sidebar.MenuAction>
                      </Sidebar.MenuItem>
                    {/each}
                  </Sidebar.Menu>
                {/if}
              </div>
            {/each}
          {/if}
        </Sidebar.GroupContent>
      </Sidebar.Group>
    </nav>
  </Sidebar.Content>
</Sidebar.Root>

<ConfirmDialog
  open={hapusTarget !== null}
  judul="Hapus chat?"
  pesan={hapusTarget === null ? '' : `"${hapusTarget.judul}" akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.`}
  labelKonfirmasi="Hapus"
  onKonfirmasi={() => {
    if (hapusTarget !== null) onDelete?.(hapusTarget.id);
    hapusTarget = null;
  }}
  onBatal={() => (hapusTarget = null)}
/>
