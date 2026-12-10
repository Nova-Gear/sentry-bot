<script lang="ts">
import { Boxes, Check } from '@lucide/svelte';
import { onMount } from 'svelte';

import { Badge } from '$lib/components/ui/badge';
import { Button } from '$lib/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';

interface InstallState {
  readonly status: 'idle' | 'running' | 'done' | 'error';
  readonly stage: string | null;
  readonly stageIndex: number;
  readonly stageTotal: number;
  readonly message: string | null;
  readonly failedStage: string | null;
}

interface InstallStage {
  readonly name: string;
  readonly title: string;
  readonly needsUserInput: boolean;
}

interface Payload {
  readonly engine: {
    readonly status: string;
    readonly version: string | null;
    readonly binaryPath: string | null;
  };
  readonly install: InstallState;
  readonly stages: readonly InstallStage[];
}

/** Ambil angka versi saja dari teks versi mesin (mis. "0.23.6"). */
function versiRingkas(versi: string): string {
  const m = /(\d+\.\d+(?:\.\d+)?)/.exec(versi);
  return m === null ? versi.replace(/\s*\(.*$/, '') : (m[1] ?? versi);
}

/** Teks lengkap versi mesin, hanya untuk bagian detail. */
function namaEngine(versi: string): string {
  return `Mesin: ${versi}`;
}

let data = $state<Payload | null>(null);
let busy = $state(false);
let error = $state<string | null>(null);

async function load(): Promise<void> {
  const res = await fetch('/api/install-hermes', { headers: { Accept: 'application/json' } });
  const body = (await res.json()) as { ok: boolean; data: Payload; error?: string };
  if (!body.ok) throw new Error(body.error ?? 'gagal memuat status');
  data = body.data;
}

async function start(): Promise<void> {
  busy = true;
  error = null;
  try {
    await fetch('/api/install-hermes', { method: 'POST' });
    await load();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal memulai';
  } finally {
    busy = false;
  }
}

async function cancel(): Promise<void> {
  await fetch('/api/install-hermes/cancel', { method: 'POST' });
  await load();
}

onMount(() => {
  void load().catch((cause: unknown) => {
    error = cause instanceof Error ? cause.message : 'gagal memuat';
  });
});

$effect(() => {
  if (data?.install.status !== 'running') return;
  const timer = setInterval(() => {
    void load().catch(() => undefined);
  }, 1500);
  return () => clearInterval(timer);
});

const installed = $derived(data?.engine.status === 'installed');
const progressPct = $derived(
  data === null || data.install.stageTotal === 0
    ? 0
    : Math.round((data.install.stageIndex / data.install.stageTotal) * 100),
);
</script>

<Card>
  <CardHeader>
    <div class="flex items-center justify-between">
      <CardTitle class="flex items-center gap-2 text-base font-semibold">
        <Boxes class="size-4 text-muted-foreground" />
        Mesin
      </CardTitle>
      <Badge variant={installed ? 'default' : 'outline'} class={installed ? 'bg-success/15 text-success' : ''}>
        {data?.engine.status ?? '…'}
      </Badge>
    </div>
  </CardHeader>

  <CardContent class="flex flex-col gap-2">
    {#if data?.engine.version}
      <!-- Nama engine tidak ditampilkan ke user; hanya angka versi yang berguna
           saat melapor masalah. Nama lengkap tetap tersedia di "Opsi lanjutan". -->
      <p class="font-mono text-xs text-muted-foreground">
        v{versiRingkas(data.engine.version)}
      </p>
    {/if}

    {#if error}
      <p class="text-xs text-destructive">{error}</p>
    {/if}

    {#if data}
      {@const install = data.install}

      {#if install.status === 'running'}
        <div class="flex flex-col gap-1.5">
          <progress
            class="h-1.5 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
            value={install.stageIndex}
            max={install.stageTotal || 1}
          ></progress>
          <p class="text-xs text-muted-foreground">
            [{install.stageIndex}/{install.stageTotal}] {install.stage ?? '…'}
            {#if install.message}— {install.message}{/if}
            <span class="ml-1 opacity-60">({progressPct}%)</span>
          </p>
          <Button variant="outline" size="sm" class="self-start" onclick={() => void cancel()}>
            batalkan
          </Button>
        </div>
      {:else if install.status === 'done'}
        <p class="text-xs text-success">Mesin terpasang.</p>
      {:else if install.status === 'error'}
        <p class="text-xs text-destructive">{install.message}</p>
        {#if install.failedStage}
          <p class="text-xs text-muted-foreground">gagal di stage: {install.failedStage}</p>
        {/if}
        <Button size="sm" class="self-start" onclick={() => void start()} disabled={busy}>
          coba lagi
        </Button>
      {:else if installed && data.engine.binaryPath}
        <!-- Engine sudah siap: cukup tampilkan status. Aksi "pasang salinan
             terpisah" jarang dipakai dan tidak boleh terlihat seperti langkah
             wajib, jadi disembunyikan di balik detail lanjutan. -->
        <p class="flex items-center gap-1.5 text-xs text-success">
          <Check class="size-3.5" /> Siap dipakai
        </p>
        <details class="text-xs text-muted-foreground">
          <summary class="cursor-pointer select-none">Opsi lanjutan</summary>
          <p class="mt-1.5">
            Lokasi mesin: <code class="break-all">{data.engine.binaryPath}</code>
          </p>
          <p class="mt-1.5">{namaEngine(data.engine.version)}</p>
          <p class="mt-1.5">
            Sentry Bot bisa memasang salinan mesin sendiri di folder datanya. Berguna bila
            kamu ingin versi terpisah dari yang sudah ada di sistem. Instalasi
            pribadimu tidak diubah.
          </p>
          <Button
            variant="outline"
            size="sm"
            class="mt-1.5"
            onclick={() => void start()}
            disabled={busy}
          >
            {busy ? 'Memulai…' : 'Pasang salinan khusus aplikasi'}
          </Button>
        </details>
      {:else}
        <p class="text-xs text-muted-foreground">
          Mesin belum terpasang. Pemasangan dijalankan di folder data aplikasi.
        </p>
        <Button size="sm" class="self-start" onclick={() => void start()} disabled={busy}>
          {busy ? 'Memulai…' : 'Pasang mesin'}
        </Button>
      {/if}
    {/if}
  </CardContent>
</Card>
