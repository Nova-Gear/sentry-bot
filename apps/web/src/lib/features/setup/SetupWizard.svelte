<script lang="ts">
/**
 * Wizard setup awal.
 *
 * Menggantikan pengaturan yang tersebar (provider, kunci, engine) dengan satu
 * alur berurutan: provider → kunci → model → engine → uji koneksi. Pola ini
 * sama seperti harness lain yang punya "get started" sekali jalan.
 */
import { Check, ChevronLeft, ChevronRight, Loader2 } from '@lucide/svelte';

import { Button } from '$lib/components/ui/button';
import * as Dialog from '$lib/components/ui/dialog';
import { Input } from '$lib/components/ui/input';
import { Label } from '$lib/components/ui/label';
import * as Select from '$lib/components/ui/select';

import { apiGet, apiPost } from '../../api/client.ts';
import { appConfig, refreshConfig } from '../../stores/app-config.svelte.ts';
import { labelProvider } from '../providers.ts';

interface Props {
  open?: boolean;
  onDone?: () => void;
}

let { open = $bindable(false), onDone }: Props = $props();

const PRESETS = [
  { value: 'deepseek', label: 'DeepSeek', url: 'https://api.deepseek.com/v1' },
  { value: 'openai', label: 'OpenAI', url: 'https://api.openai.com/v1' },
  { value: 'anthropic', label: 'Anthropic', url: 'https://api.anthropic.com/v1' },
  { value: 'custom', label: 'Lainnya (URL sendiri)', url: '' },
] as const;

// Engine lebih dulu: tanpa Hermes, model & kunci tidak bisa diuji/dipakai.
const LANGKAH = ['Engine', 'Provider', 'Kunci API', 'Model', 'Login', 'Selesai'] as const;

let langkah = $state(0);
// Inisialisasi dari konfigurasi aktif agar wizard tidak mengosongkan model.
$effect(() => {
  if (open && langkah === 4) {
    void muatOauth();
  }
});

$effect(() => {
  // `appConfig.value` bisa null saat config masih dimuat: jangan akses `model`
  // sebelum yakin ada, kalau tidak effect melempar TypeError.
  const cfg = appConfig.value;
  if (cfg === undefined || cfg === null || model.length > 0) {
    return;
  }
  const info = cfg.model;
  if (info === undefined) {
    return;
  }
  model = info.model;
  provider = info.provider;
  baseUrl = info.baseUrl;
});
let provider = $state('deepseek');
let baseUrl = $state('https://api.deepseek.com/v1');
let apiKey = $state('');
let model = $state('');
let modelList = $state<readonly { id: string; label: string }[]>([]);
let memuatModel = $state(false);
let busy = $state(false);
let ujiHasil = $state<string | null>(null);
let ujiOk = $state<boolean | null>(null);
let error = $state<string | null>(null);

// ── Login provider (OAuth device code) ──
interface LoginInfo {
  status: 'idle' | 'waiting' | 'done' | 'error';
  provider: string | null;
  verificationUrl: string | null;
  userCode: string | null;
  message: string | null;
}
let oauthProviders = $state<readonly string[]>([]);

let oauthAuthed = $state(false);
let login = $state<LoginInfo>({
  status: 'idle',
  provider: null,
  verificationUrl: null,
  userCode: null,
  message: null,
});
let loginProvider = $state('nous');
let loginBusy = $state(false);
let pollTimer: ReturnType<typeof setInterval> | null = null;

/** Muat status OAuth sekali. */
async function muatOauth(): Promise<void> {
  try {
    const d = await apiGet<{
      login: LoginInfo;
      authenticated: boolean;
      providers: readonly string[];
    }>('/api/oauth');
    login = d.login;
    oauthAuthed = d.authenticated;
    oauthProviders = d.providers;
    if (d.providers.length > 0 && !d.providers.includes(loginProvider)) {
      loginProvider = d.providers[0] ?? 'nous';
    }
  } catch {
    // panel tetap tampil walau status gagal dimuat
  }
}

/** Mulai login lalu pantau sampai selesai/gagal. */
async function mulaiLogin(): Promise<void> {
  loginBusy = true;
  error = null;
  try {
    await apiPost<{ provider: string }, unknown>('/api/oauth/start', { provider: loginProvider });
    await muatOauth();
    if (pollTimer !== null) clearInterval(pollTimer);
    // Polling ringan: device code butuh user menyelesaikan login di browser.
    pollTimer = setInterval(() => {
      void muatOauth().then(() => {
        if (login.status !== 'waiting' && pollTimer !== null) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      });
    }, 2_000);
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal memulai login';
  } finally {
    loginBusy = false;
  }
}

function hentikanPoll(): void {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

const engineSiap = $derived(appConfig.value?.engine.status === 'installed');

// ── Instalasi engine dari dalam wizard ──
let memasang = $state(false);
let progres = $state<{ stage: string | null; index: number; total: number }>({
  stage: null,
  index: 0,
  total: 0,
});
let gagalPasang = $state<string | null>(null);

/**
 * Pasang engine Hermes langsung dari wizard.
 *
 * Engine adalah syarat mutlak: tanpa Hermes semua chat gagal. Menyuruh user
 * "buka panel Engine lain" setelah wizard adalah alur yang membingungkan,
 * jadi instalasi dilakukan di sini dengan status progres.
 */
async function pasangEngine(): Promise<void> {
  memasang = true;
  gagalPasang = null;
  try {
    await apiPost<Record<string, never>, unknown>('/api/install-hermes', {});
    for (let i = 0; i < 600; i += 1) {
      await new Promise((r) => setTimeout(r, 1_500));
      const st = await apiGet<{
        engine: { status: string };
        install: {
          status: string;
          stage: string | null;
          stageIndex: number;
          stageTotal: number;
          message: string | null;
        };
      }>('/api/install-hermes');
      progres = {
        stage: st.install.stage,
        index: st.install.stageIndex,
        total: st.install.stageTotal,
      };
      await refreshConfig();
      if (appConfig.value?.engine.status === 'installed') {
        return;
      }
      if (st.install.status === 'error') {
        gagalPasang = st.install.message ?? 'instalasi gagal';
        return;
      }
    }
  } catch (cause) {
    gagalPasang = cause instanceof Error ? cause.message : 'gagal memasang engine';
  } finally {
    memasang = false;
  }
}

function pilihProvider(nilai: string): void {
  provider = nilai;
  const preset = PRESETS.find((p) => p.value === nilai);
  if (preset !== undefined && preset.url.length > 0) {
    baseUrl = preset.url;
  }
}

/** Ambil daftar model dari provider setelah kunci tersimpan. */
async function muatModel(): Promise<void> {
  memuatModel = true;
  error = null;
  try {
    const info = await apiGet<{
      active: { model: string };
      presets: readonly { model: string; label: string; isActive: boolean }[];
    }>('/api/models');
    modelList = info.presets.map((p) => ({ id: p.model, label: p.label }));
    if (model.length === 0) {
      model = info.active.model;
    }
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal memuat model';
  } finally {
    memuatModel = false;
  }
}

async function simpanKoneksi(): Promise<void> {
  busy = true;
  error = null;
  try {
    // Model harus diisi: memakai 'default' membuat provider menolak model yang
    // tidak dikenal. Bila user belum memilih, ambil model aktif yang ada.
    const modelDipilih =
      model.trim().length > 0 ? model.trim() : (appConfig.value?.model.model ?? '');
    if (modelDipilih.length === 0) {
      throw new Error('Pilih model terlebih dahulu');
    }
    await apiPost<Record<string, string>, unknown>('/api/models', {
      provider,
      model: modelDipilih,
      baseUrl,
    });
    if (apiKey.trim().length > 0) {
      await apiPost<{ apiKey: string }, unknown>('/api/api-key', { apiKey: apiKey.trim() });
    }
    await refreshConfig();
    await muatModel();
    langkah = 2;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal menyimpan';
  } finally {
    busy = false;
  }
}

async function pilihModel(nilai: string): Promise<void> {
  busy = true;
  error = null;
  try {
    await apiPost<Record<string, string>, unknown>('/api/models', {
      provider: appConfig.value?.model.provider ?? provider,
      model: nilai,
      baseUrl: appConfig.value?.model.baseUrl ?? baseUrl,
    });
    model = nilai;
    await refreshConfig();
    langkah = 3;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal memilih model';
  } finally {
    busy = false;
  }
}

/** Uji cepat: minta balasan satu kata dari model aktif. */
async function ujiKoneksi(): Promise<void> {
  busy = true;
  ujiHasil = null;
  ujiOk = null;
  try {
    const res = await apiPost<{ text: string }, { ok: boolean; detail: string }>(
      '/api/test-connection',
      { text: 'balas satu kata: OK' },
    );
    ujiOk = res.ok;
    ujiHasil = res.detail;
  } catch (cause) {
    ujiOk = false;
    ujiHasil = cause instanceof Error ? cause.message : 'gagal menguji';
  } finally {
    busy = false;
  }
}

function selesai(): void {
  hentikanPoll();
  open = false;
  onDone?.();
}
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>Setup Sentry Bot</Dialog.Title>
      <Dialog.Description>
        Langkah {langkah + 1} dari {LANGKAH.length}: {LANGKAH[langkah]}
      </Dialog.Description>
    </Dialog.Header>

    <div class="flex items-center gap-1.5 py-2">
      {#each LANGKAH as nama, i (nama)}
        <div
          class="h-1 flex-1 rounded-full {i <= langkah ? 'bg-primary' : 'bg-muted'}"
          title={nama}
        ></div>
      {/each}
    </div>

    <div class="flex flex-col gap-3 py-2">
      {#if langkah === 1}
        <div class="flex flex-col gap-1">
          <Label for="wz-provider" class="text-sm">Provider</Label>
          <Select.Root type="single" value={provider} onValueChange={pilihProvider}>
            <Select.Trigger id="wz-provider" class="h-9 w-full text-sm" aria-label="pilih provider">
              {PRESETS.find((p) => p.value === provider)?.label ?? provider}
            </Select.Trigger>
            <Select.Content>
              {#each PRESETS as p (p.value)}
                <Select.Item value={p.value} label={p.label}>{p.label}</Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>
        </div>
        <div class="flex flex-col gap-1">
          <Label for="wz-url" class="text-sm">URL endpoint</Label>
          <Input id="wz-url" bind:value={baseUrl} class="font-mono text-sm" />
        </div>
      {:else if langkah === 2}
        <div class="flex flex-col gap-1">
          <Label for="wz-key" class="text-sm">Kunci API</Label>
          <Input
            id="wz-key"
            type="password"
            bind:value={apiKey}
            placeholder="sk-…"
            autocomplete="off"
            class="font-mono text-sm"
          />
          <p class="text-xs text-muted-foreground">
            Disimpan di Keychain macOS, tidak ditulis sebagai teks di file config.
          </p>
        </div>
      {:else if langkah === 3}
        <div class="flex flex-col gap-1">
          <Label for="wz-model" class="text-sm">Model</Label>
          {#if modelList.length > 0}
            <Select.Root type="single" value={model} onValueChange={(v) => void pilihModel(v)}>
              <Select.Trigger id="wz-model" class="h-9 w-full text-sm" aria-label="pilih model">
                {modelList.find((m) => m.id === model)?.label ?? model}
              </Select.Trigger>
              <Select.Content>
                {#each modelList as m (m.id)}
                  <Select.Item value={m.id} label={m.label}>{m.label} — {m.id}</Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
          {:else}
            <Input id="wz-model" bind:value={model} class="font-mono text-sm" placeholder="nama model" />
            <Button variant="outline" size="sm" disabled={memuatModel} onclick={() => void muatModel()}>
              {memuatModel ? 'Memuat…' : 'Muat daftar model'}
            </Button>
          {/if}
        </div>
      {:else if langkah === 4}
        <div class="flex flex-col gap-2">
          <p class="text-sm">
            Login provider (opsional) untuk provider yang memakai akun, bukan kunci API.
          </p>
          {#if oauthAuthed}
            <p class="flex items-center gap-1.5 text-xs text-success">
              <Check class="size-3.5" /> sudah login
            </p>
          {/if}
          <div class="flex items-end gap-2">
            <div class="flex flex-1 flex-col gap-1">
              <Label for="wz-oauth" class="text-sm">Provider</Label>
              <Select.Root type="single" value={loginProvider} onValueChange={(v) => (loginProvider = v)}>
                <Select.Trigger id="wz-oauth" class="h-9 w-full text-sm" aria-label="pilih provider login">
                  {labelProvider(loginProvider)}
                </Select.Trigger>
                <Select.Content>
                  {#each oauthProviders as p (p)}
                    <Select.Item value={p} label={labelProvider(p)}>{labelProvider(p)}</Select.Item>
                  {/each}
                </Select.Content>
              </Select.Root>
            </div>
            <Button
              size="sm"
              disabled={loginBusy || login.status === 'waiting'}
              onclick={() => void mulaiLogin()}
            >
              {login.status === 'waiting' ? 'Menunggu…' : 'Login'}
            </Button>
          </div>
          {#if login.status === 'waiting' && login.verificationUrl !== null}
            <div class="rounded-md border border-border/60 p-2 text-xs">
              <p class="mb-1">Buka tautan ini lalu masukkan kode:</p>
              <a
                class="break-all text-primary underline"
                href={login.verificationUrl}
                target="_blank"
                rel="noreferrer"
              >
                {login.verificationUrl}
              </a>
              {#if login.userCode !== null}
                <p class="mt-1 font-mono text-sm">{login.userCode}</p>
              {/if}
            </div>
          {/if}
          {#if login.message !== null}
            <p
              class="text-xs {login.status === 'error'
                ? 'text-destructive'
                : 'text-muted-foreground'}"
            >
              {login.message}
            </p>
          {/if}
          <p class="text-xs text-muted-foreground">
            Kredensial disimpan oleh Hermes. Langkah ini boleh dilewati bila memakai kunci API.
          </p>
        </div>
      {:else if langkah === 0}
        <div class="flex flex-col gap-3">
          <div class="rounded-md border border-border/60 p-3">
            <p class="text-sm font-medium">Engine Hermes</p>
            <p class="mt-1 text-xs text-muted-foreground">
              Mesin yang menjalankan agent (tool, terminal, file). Tanpa engine ini
              chat tidak bisa berjalan sama sekali.
            </p>
            {#if engineSiap}
              <p class="mt-2 flex items-center gap-1.5 text-xs text-success">
                <Check class="size-3.5" /> Terpasang dan siap
              </p>
            {:else if memasang}
              <p class="mt-2 flex items-center gap-1.5 text-xs">
                <Loader2 class="size-3.5 animate-spin" />
                Memasang{progres.stage ? `: ${progres.stage}` : '…'}
                {#if progres.total > 0} ({progres.index}/{progres.total}){/if}
              </p>
            {:else}
              <Button size="sm" class="mt-2" onclick={() => void pasangEngine()}>
                Pasang engine Hermes
              </Button>
              <p class="mt-1 text-xs text-muted-foreground">
                Mengunduh dan memasang otomatis. Butuh koneksi internet.
              </p>
            {/if}
            {#if gagalPasang !== null}
              <p class="mt-2 text-xs text-destructive">{gagalPasang}</p>
            {/if}
          </div>

          <div class="flex flex-col gap-1">
            <p class="text-sm font-medium">Uji koneksi</p>
            <p class="text-xs text-muted-foreground">
              Kirim satu pesan pendek untuk memastikan provider dan kunci benar-benar bekerja.
            </p>
            <Button
              variant="outline"
              size="sm"
              class="self-start"
              disabled={busy || !engineSiap}
              onclick={() => void ujiKoneksi()}
            >
              {busy ? 'Menguji…' : 'Uji koneksi ke model'}
            </Button>
            {#if ujiHasil !== null}
              <p class="text-xs {ujiOk ? 'text-success' : 'text-destructive'}">{ujiHasil}</p>
            {/if}
          </div>
        </div>
      {:else}
        <p class="text-sm">
          Setup selesai. Kamu bisa langsung mulai chat, dan mengubah apa pun lewat
          pengaturan.
        </p>
      {/if}

      {#if error}
        <p class="text-xs text-destructive">{error}</p>
      {/if}
    </div>

    <Dialog.Footer class="flex justify-between gap-2">
      <Button variant="ghost" size="sm" disabled={langkah === 0} onclick={() => (langkah -= 1)}>
        <ChevronLeft class="size-4" /> Kembali
      </Button>
      {#if langkah === 5}
        <Button size="sm" onclick={selesai}>Mulai chat</Button>
      {:else if langkah === 2}
        <Button size="sm" disabled={busy} onclick={() => void simpanKoneksi()}>
          {#if busy}<Loader2 class="size-4 animate-spin" />{/if}
          Simpan &amp; lanjut <ChevronRight class="size-4" />
        </Button>
      {:else}
        <Button size="sm" onclick={() => (langkah += 1)}>
          Lanjut <ChevronRight class="size-4" />
        </Button>
      {/if}
    </Dialog.Footer>

  </Dialog.Content>
</Dialog.Root>
