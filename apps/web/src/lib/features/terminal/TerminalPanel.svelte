<script lang="ts">
import { TerminalSquare } from '@lucide/svelte';
import { onMount } from 'svelte';

// Wajib: tanpa stylesheet ini elemen internal xterm (char-measure, helper
// textarea, layer canvas) tidak disembunyikan/positioned, sehingga karakter
// dummy pengukur (`%%%%…`) ikut ter-render sebagai teks di layar.
import '@xterm/xterm/css/xterm.css';

import {
  closeTerminal,
  openTerminal,
  resizeTerminal,
  sendInput,
} from '../../api/terminal-socket.ts';

let host: HTMLDivElement | null = $state(null);
let failed = $state<string | null>(null);

onMount(() => {
  if (host === null) return;

  let disposed = false;
  let cleanup: (() => void) | null = null;

  void (async () => {
    try {
      const [{ Terminal }, { FitAddon }] = await Promise.all([
        import('@xterm/xterm'),
        import('@xterm/addon-fit'),
      ]);
      if (disposed || host === null) return;

      const term = new Terminal({
        fontSize: 12,
        cursorBlink: true,
        // Hindari glyph custom (powerline/box-drawing) yang pada DPR 2 di
        // beberapa GPU macOS dirender sebagai deretan kotak rusak.
        customGlyphs: false,
        letterSpacing: 0,
        fontFamily: "'Menlo', 'SF Mono', ui-monospace, monospace",
        theme: {
          background: '#262624',
          foreground: '#faf9f5',
          cursor: '#a9563a',
          selectionBackground: '#3f3d3a',
        },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(host);
      // Beri satu frame agar host punya ukuran final sebelum fit(). Tanpa ini
      // xterm menghitung kolom/baris saat lebar masih 0 dan glyph prompt
      // dirender rusak (deretan karakter kotak di awal sesi).
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      fit.fit();
      term.clear();

      openTerminal(term.cols, term.rows, (data) => term.write(data));
      term.onData((data) => sendInput(data));

      const syncSize = () => {
        fit.fit();
        resizeTerminal(term.cols, term.rows);
      };
      syncSize();

      const observer = new ResizeObserver(() => syncSize());
      observer.observe(host);

      cleanup = () => {
        observer.disconnect();
        closeTerminal();
        term.dispose();
      };
    } catch (cause) {
      failed = cause instanceof Error ? cause.message : 'gagal memuat terminal';
    }
  })();

  return () => {
    disposed = true;
    cleanup?.();
  };
});
</script>

<section class="flex min-h-0 flex-1 flex-col border-t border-border/70 bg-background">
  <header class="flex items-center gap-1.5 border-b border-border/70 bg-muted/30 px-3 py-1.5">
    <TerminalSquare class="size-3.5 text-muted-foreground" />
    <span class="text-xs text-muted-foreground">Terminal</span>
  </header>

  {#if failed}
    <p class="px-3 py-2 text-xs text-destructive">{failed}</p>
  {:else}
    <div class="min-h-0 flex-1 px-1 py-1" bind:this={host}></div>
  {/if}
</section>
