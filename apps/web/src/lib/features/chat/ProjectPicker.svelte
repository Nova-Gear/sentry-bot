<script lang="ts">
/**
 * ProjectBadge — menampilkan folder kerja chat yang sedang dibuka.
 *
 * Dulu ini picker yang bisa mengganti folder kapan saja. Itu berbahaya: chat
 * yang sedang membahas proyek A bisa tiba-tiba menulis ke folder B karena
 * konteks percakapan tidak ikut berubah. Sesuai pola harness, folder ditetapkan
 * saat chat dibuat (lihat NewChatDialog), jadi di sini hanya ditampilkan.
 */
import { FolderOpen, Lock } from '@lucide/svelte';

import { appConfig } from '../../stores/app-config.svelte.ts';
import { chat } from '../../stores/chat.svelte.ts';

let workdir = $state<string | null>(null);

const basename = $derived(
  workdir === null || workdir.length === 0
    ? 'tanpa folder'
    : (workdir.split('/').filter(Boolean).pop() ?? workdir),
);

async function load(): Promise<void> {
  if (!chat.activeId) {
    workdir = null;
    return;
  }
  try {
    const res = await fetch(`/api/workdir?session=${encodeURIComponent(chat.activeId)}`, {
      headers: { Accept: 'application/json' },
    });
    const body = (await res.json()) as { ok: boolean; data?: { workdir: string } };
    if (body.ok && body.data) {
      workdir = body.data.workdir;
    }
  } catch {
    // hanya informatif
  }
}

$effect(() => {
  void chat.activeId;
  void chat.sessions.length;
  void load();
});
</script>

<span
  class="flex max-w-40 items-center gap-1.5 rounded-md border border-border/60 px-2 py-1 text-xs text-muted-foreground"
  title={workdir ?? 'belum ada folder'} 
  aria-label="folder proyek: {basename}"
>
  <FolderOpen class="size-3.5 shrink-0 opacity-70" />
  <span class="truncate">{basename}</span>
  {#if chat.activeId !== null}
    <Lock class="size-3 shrink-0 opacity-40" aria-hidden="true" />
  {/if}
</span>
