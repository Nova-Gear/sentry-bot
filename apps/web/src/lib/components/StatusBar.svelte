<script lang="ts">
import type { ChatMessage } from '@sentry-bot/shared-types';
import { cn } from '$lib/utils';
import { appConfig } from '../stores/app-config.svelte.ts';

interface Props {
  /**
   * Pesan sesi aktif. Dikirim sebagai prop, bukan dibaca lewat getter store:
   * getter tidak selalu memicu reaksi komponen, sehingga indikator konteks
   * sempat selalu menampilkan "0.0% terpakai".
   */
  messages?: readonly ChatMessage[];
}

let { messages = [] }: Props = $props();

const dot = (ok: boolean) => (ok ? 'bg-success' : 'bg-destructive');

/**
 * Perkiraan token yang benar-benar dikirim ke model untuk percakapan ini.
 *
 * `tokensUsed` TIDAK dipakai: nilainya token kumulatif sepanjang sesi (bisa
 * 120.963 padahal jawabannya 448 karakter), sehingga status bar menampilkan
 * "928K/1.0M" padahal konteks sebenarnya ~2K. Ukuran dihitung dari isi pesan,
 * sama seperti perbaikan pada auto-compact (rasio 4 karakter/token).
 */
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

/** Sisa konteks (null bila batas model belum diketahui). */
const sisaKonteks = $derived.by(() => {
  const total = appConfig.value?.model.contextWindow;
  if (total === undefined || total <= 0) return null;
  return Math.max(0, total - tokenTerpakai);
});

/** Persentase konteks terpakai (0–100). */
const persenTerpakai = $derived.by(() => {
  const total = appConfig.value?.model.contextWindow;
  if (total === undefined || total <= 0 || sisaKonteks === null) return null;
  return Math.min(100, Math.max(0, (tokenTerpakai / total) * 100));
});

/**
 * Ringkas angka konteks: 1048576 -> "1M", 128000 -> "128K".
 *
 * Untuk angka KECIL dipakai nilai persis, karena pembulatan membuat "sisa 1.9K
 * dari 1M" tampil menyesatkan sebagai "1M" — dulu status bar menampilkan
 * "1.0M/1.0M" sampai persen kecil tidak terlihat sama sekali.
 */
function ringkas(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

/** Tampilkan sebagai "terpakai"/"batas" agar jelas mana yang dimaksud. */
const labelKonteks = $derived.by(() => {
  const total = appConfig.value?.model.contextWindow;
  if (total === undefined || total <= 0) return '';
  return `${ringkas(tokenTerpakai)}/${ringkas(total)}`;
});
</script>

<footer
  class="flex h-7 shrink-0 items-center gap-2 border-t border-border/70 bg-background px-3 text-xs text-muted-foreground"
>
  {#if appConfig.loading}
    <span>menghubungkan…</span>
  {:else if appConfig.error}
    <span class="text-destructive">backend tidak terjangkau</span>
  {:else if appConfig.value}
    <!--
      Hanya keadaan yang BUTUH perhatian yang ditampilkan. Sebelumnya baris ini
      selalu menampilkan platform, arsitektur, status engine, dan status gateway
      — informasi diagnostik yang tidak berguna saat mengetik dan membuat area
      bawah terasa penuh (keluhan UX). Detail lengkap tetap ada di Setting.
    -->
    {#if appConfig.value.engine.status !== 'installed'}
      <span class="flex items-center gap-1.5 text-destructive">
        <span class={cn('size-1.5 rounded-full', dot(false))}></span>
        mesin belum siap
      </span>
    {:else if appConfig.value.gateway !== 'ready'}
      <span class="flex items-center gap-1.5 text-destructive">
        <span class={cn('size-1.5 rounded-full', dot(false))}></span>
        mesin tidak terjangkau
      </span>
    {/if}
    {#if appConfig.value.model.contextWindow !== undefined}
      <span class="opacity-40">·</span>
      <!-- Indikator konteks: lingkaran terisi sebanding pemakaian (pola OpenCode). -->
      <span
        class="ml-auto flex items-center gap-1.5"
        title={persenTerpakai === null
          ? `Batas konteks ${ringkas(appConfig.value.model.contextWindow)} token`
          : `${persenTerpakai.toFixed(1)}% terpakai · ±${tokenTerpakai.toLocaleString('id-ID')} dari ${appConfig.value.model.contextWindow.toLocaleString('id-ID')} token`}
        aria-label={persenTerpakai === null
          ? 'batas konteks'
          : `konteks terpakai ${Math.round(persenTerpakai)} persen`}
      >
        <!-- progress-circle mengikuti OpenCode
             (feedback/progress-circle/progress-circle.css):
             diputar -90deg, trek = background-bg-layer-04,
             isi = icon-icon-base, transisi stroke-dashoffset 0.35s.
             Ambang peringatan tetap memakai warna state bila >60% / >85%. -->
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
            class={persenTerpakai !== null && persenTerpakai > 85
              ? 'text-destructive transition-[stroke-dashoffset] duration-[350ms] ease-[cubic-bezier(0.65,0,0.35,1)]'
              : persenTerpakai !== null && persenTerpakai > 60
                ? 'text-amber-500 transition-[stroke-dashoffset] duration-[350ms] ease-[cubic-bezier(0.65,0,0.35,1)]'
                : 'text-foreground transition-[stroke-dashoffset] duration-[350ms] ease-[cubic-bezier(0.65,0,0.35,1)]'}
            stroke-dasharray={`${Math.max(persenTerpakai === null ? 0 : 0.6, (persenTerpakai ?? 0) * 0.377)} 37.7`}
          />
        </svg>
        {labelKonteks}
      </span>
    {/if}
  {/if}
</footer>
