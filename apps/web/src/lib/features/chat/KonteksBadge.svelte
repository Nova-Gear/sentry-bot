<script lang="ts">
  /**
   * KonteksBadge — indikator pemakaian konteks di header.
   *
   * Sebelumnya di bilah status dasar jendela. LAYOUT.md §8 mencatat bahwa
   * OpenCode tidak punya bilah status: indikator duduk di dekat identitas sesi.
   * Karena itu ia dipindah ke header.
   *
   * Angka dihitung dari isi percakapan (bukan `tokensUsed` yang kumulatif) —
   * lihat GAP.md P1.
   */
  import type { ChatMessage } from '@sentry-bot/shared-types';
  import { cn } from '$lib/utils';
  import { appConfig } from '../../stores/app-config.svelte.ts';

  interface Props {
    messages?: readonly ChatMessage[];
  }

  let { messages = [] }: Props = $props();

  /** Perkiraan token yang dikirim ke model (± 4 karakter/token). */
  const tokenTerpakai = $derived.by(() => {
    if (messages.length === 0) return 0;
    const karakter = messages.reduce(
      (n, m) =>
        n +
        m.blocks.reduce(
          (t, b) => t + (b.type === 'text' ? b.text.length : b.type === 'code' ? b.code.length : 0),
          0,
        ),
      0,
    );
    return Math.ceil(karakter / 4);
  });

  const total = $derived(appConfig.value?.model.contextWindow ?? 0);
  const persen = $derived(
    total > 0 ? Math.min(100, Math.max(0, (tokenTerpakai / total) * 100)) : null,
  );

  /** 1048576 → "1.0M", 7607 → "8K", 146 → "146". */
  function ringkas(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
    if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
    return String(n);
  }

  const label = $derived(total > 0 ? `${ringkas(tokenTerpakai)}/${ringkas(total)}` : '');
</script>

{#if total > 0}
  <span
    class={cn(
      'hidden shrink-0 items-center gap-1.5 font-mono text-[11px] text-muted-foreground @lg:flex',
      persen !== null && persen > 85 && 'text-destructive',
      persen !== null && persen > 60 && persen <= 85 && 'text-amber-500',
    )}
    title={persen === null
      ? `Batas konteks ${total.toLocaleString('id-ID')} token`
      : `${persen.toFixed(1)}% terpakai · ±${tokenTerpakai.toLocaleString('id-ID')} dari ${total.toLocaleString('id-ID')} token`}
    aria-label={persen === null ? 'batas konteks' : `konteks terpakai ${Math.round(persen)} persen`}
  >
    <!-- progress-circle mengikuti OpenCode
         (feedback/progress-circle/progress-circle.css): diputar -90deg,
         trek = layer-04 (opacity), isi = currentColor,
         transisi stroke-dashoffset 0.35s. -->
    <svg viewBox="0 0 16 16" class="block size-3.5" style="transform: rotate(-90deg)" aria-hidden="true">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2.5" class="opacity-25" />
      <circle
        cx="8"
        cy="8"
        r="6"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        class="transition-[stroke-dashoffset] duration-[350ms] ease-[cubic-bezier(0.65,0,0.35,1)]"
        stroke-dasharray={`${Math.max(persen === null ? 0 : 0.6, (persen ?? 0) * 0.377)} 37.7`}
      />
    </svg>
    {label}
  </span>
{/if}
