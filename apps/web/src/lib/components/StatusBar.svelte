<script lang="ts">
import { cn } from '$lib/utils';
import { appConfig } from '../stores/app-config.svelte.ts';
import { chat } from '../stores/chat.svelte.ts';

const dot = (ok: boolean) => (ok ? 'bg-success' : 'bg-destructive');

/** Sisa konteks berdasarkan token pesan terakhir (null bila belum diketahui). */
const sisaKonteks = $derived.by(() => {
  const total = appConfig.value?.model.contextWindow;
  if (total === undefined || total <= 0) return null;
  const terakhir = [...chat.messages].reverse().find((m) => typeof m.tokensUsed === 'number');
  if (terakhir?.tokensUsed === undefined) return null;
  return Math.max(0, total - terakhir.tokensUsed);
});

/** Persentase konteks terpakai (0–100). */
const persenTerpakai = $derived.by(() => {
  const total = appConfig.value?.model.contextWindow;
  if (total === undefined || total <= 0 || sisaKonteks === null) return null;
  return Math.min(100, Math.max(0, ((total - sisaKonteks) / total) * 100));
});

/**
 * Ringkas angka konteks: 1048576 -> "1.0M", 128000 -> "128K".
 * Ditampilkan agar user tahu batas konteks model seperti di harness lain.
 */
function ringkas(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}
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
          : `${persenTerpakai.toFixed(1)}% terpakai · sisa ${ringkas(sisaKonteks ?? 0)} dari ${ringkas(appConfig.value.model.contextWindow)} token`}
        aria-label={persenTerpakai === null
          ? 'batas konteks'
          : `konteks terpakai ${Math.round(persenTerpakai)} persen`}
      >
        <svg viewBox="0 0 16 16" class="size-3.5 -rotate-90" aria-hidden="true">
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2.5" class="opacity-25" />
          <circle
            cx="8"
            cy="8"
            r="6"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            class={persenTerpakai !== null && persenTerpakai > 85 ? 'text-destructive' : persenTerpakai !== null && persenTerpakai > 60 ? 'text-amber-500' : 'text-primary'}
            stroke-dasharray={`${Math.max(persenTerpakai === null ? 0 : 0.6, (persenTerpakai ?? 0) * 0.377)} 37.7`}
          />
        </svg>
        {#if sisaKonteks !== null}
          {ringkas(sisaKonteks)}/{ringkas(appConfig.value.model.contextWindow)}
        {:else}
          {ringkas(appConfig.value.model.contextWindow)}
        {/if}
      </span>
    {/if}
  {/if}
</footer>
