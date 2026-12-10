<script lang="ts">
import { Copy, LogIn, ShieldCheck } from '@lucide/svelte';
import { onMount } from 'svelte';

import { Badge } from '$lib/components/ui/badge';
import { Button } from '$lib/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';
import { apiGet, apiPost } from '../../api/client.ts';

interface LoginState {
  readonly status: 'idle' | 'waiting' | 'done' | 'error';
  readonly provider: string | null;
  readonly verificationUrl: string | null;
  readonly userCode: string | null;
  readonly message: string | null;
}

interface Payload {
  readonly login: LoginState;
  readonly authenticated: boolean;
  readonly providers: readonly string[];
}

let data = $state<Payload | null>(null);
let error = $state<string | null>(null);
let busy = $state(false);
let copied = $state<string | null>(null);

async function load(): Promise<void> {
  data = await apiGet<Payload>('/api/oauth');
}

async function start(provider: string): Promise<void> {
  busy = true;
  error = null;
  try {
    await apiPost<{ provider: string }, { started: boolean }>('/api/oauth/start', { provider });
    await load();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal memulai login';
  } finally {
    busy = false;
  }
}

async function cancel(): Promise<void> {
  await apiPost<Record<string, never>, { cancelled: boolean }>('/api/oauth/cancel', {});
  await load();
}

async function copy(text: string, what: string): Promise<void> {
  await navigator.clipboard?.writeText(text);
  copied = what;
  setTimeout(() => (copied = null), 1500);
}

onMount(() => {
  void load().catch((cause: unknown) => {
    error = cause instanceof Error ? cause.message : 'gagal memuat status';
  });
});

$effect(() => {
  if (data?.login.status !== 'waiting') return;
  const timer = setInterval(() => {
    void load().catch(() => undefined);
  }, 1500);
  return () => clearInterval(timer);
});

import { labelProvider } from '../providers.ts';
</script>

<Card>
  <CardHeader>
    <div class="flex items-center justify-between">
      <CardTitle class="flex items-center gap-2 text-base font-semibold">
        <ShieldCheck class="size-4 text-muted-foreground" />
        Provider dengan login akun
      </CardTitle>
      <Badge
        variant={data?.authenticated ? 'default' : 'outline'}
        class={data?.authenticated ? 'bg-success/15 text-success' : ''}
      >
        {data?.authenticated ? 'sudah login' : 'belum login'}
      </Badge>
    </div>
  </CardHeader>

  <CardContent class="flex flex-col gap-2">
    <p class="text-xs text-muted-foreground">
      Untuk provider yang autentikasinya lewat <strong>akun/langganan</strong>, bukan
      kunci API: {data?.providers.map((p) => labelProvider(p)).join(', ') || '—'}. Login membuka
      halaman provider lalu meminta kode.
    </p>
    {#if error}
      <p class="text-xs text-destructive">{error}</p>
    {/if}

    {#if data}
      {@const login = data.login}

      {#if login.status === 'waiting'}
        <p class="text-xs text-muted-foreground">buka tautan ini lalu masukkan kode:</p>

        {#if login.verificationUrl}
          <div class="flex items-center gap-2">
            <a
              class="flex-1 truncate text-xs text-ring underline-offset-2 hover:underline"
              href={login.verificationUrl}
              target="_blank"
              rel="noreferrer">{login.verificationUrl}</a
            >
            <Button
              variant="outline"
              size="sm"
              class="h-7 gap-1 text-xs"
              onclick={() => void copy(login.verificationUrl ?? '', 'url')}
            >
              <Copy class="size-3" />
              {copied === 'url' ? 'tersalin' : 'salin'}
            </Button>
          </div>
        {/if}

        {#if login.userCode}
          <div class="flex items-center gap-2">
            <code class="rounded bg-muted px-2 py-1 font-mono text-base tracking-widest">
              {login.userCode}
            </code>
            <Button
              variant="outline"
              size="sm"
              class="h-7 gap-1 text-xs"
              onclick={() => void copy(login.userCode ?? '', 'code')}
            >
              <Copy class="size-3" />
              {copied === 'code' ? 'tersalin' : 'salin kode'}
            </Button>
          </div>
        {/if}

        <p class="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span class="size-1.5 animate-pulse rounded-full bg-primary"></span>
          menunggu persetujuan…
        </p>
        <Button variant="outline" size="sm" class="self-start" onclick={() => void cancel()}>
          batalkan
        </Button>
      {:else if login.status === 'done'}
        <p class="text-xs text-success">{login.message}</p>
        <Button
          variant="outline"
          size="sm"
          class="self-start"
          onclick={() => void start(login.provider ?? 'nous')}
          disabled={busy}
        >
          login ulang
        </Button>
      {:else}
        {#if login.status === 'error' && login.message}
          <p class="text-xs text-destructive">{login.message}</p>
        {/if}
        <p class="text-xs text-muted-foreground">
          Memilih provider membuka halamannya di browser, lalu masukkan kode yang
          ditampilkan. Kredensial disimpan di mesin lokal.
        </p>
        <div class="flex flex-wrap gap-1.5">
          {#each data.providers as provider (provider)}
            <Button
              variant="secondary"
              size="sm"
              class="gap-1.5"
              disabled={busy}
              onclick={() => void start(provider)}
            >
              <LogIn class="size-3.5" />
              {labelProvider(provider)}
            </Button>
          {/each}
        </div>
      {/if}
    {/if}
  </CardContent>
</Card>
