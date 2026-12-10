<script lang="ts">
/**
 * Panel koneksi provider.
 *
 * Sebelumnya panel ini hanya menyimpan API key, tanpa URL provider — sehingga
 * user tidak tahu key itu dipakai ke endpoint mana. Sekarang satu form
 * menangani: provider, URL endpoint, model, dan kunci — lalu menyimpannya
 * sekaligus agar tidak ada kemungkinan "key tersimpan tapi endpoint salah".
 */
import { KeyRound } from '@lucide/svelte';

import { Badge } from '$lib/components/ui/badge';
import { Button } from '$lib/components/ui/button';
import ConfirmDialog from '$lib/components/ui/confirm-dialog/confirm-dialog.svelte';
import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';
import { Input } from '$lib/components/ui/input';
import { Label } from '$lib/components/ui/label';
import * as Select from '$lib/components/ui/select';

import { apiDelete, apiPost } from '../../api/client.ts';
import { appConfig, refreshConfig, saveApiKey } from '../../stores/app-config.svelte.ts';

interface Props {
  apiKeySet?: boolean;
  onSaved?: () => void;
}

let { apiKeySet = false, onSaved }: Props = $props();

const PRESETS = [
  { value: 'deepseek', label: 'DeepSeek', url: 'https://api.deepseek.com/v1' },
  { value: 'openai', label: 'OpenAI', url: 'https://api.openai.com/v1' },
  { value: 'anthropic', label: 'Anthropic', url: 'https://api.anthropic.com/v1' },
  { value: 'custom', label: 'custom (URL sendiri)', url: '' },
] as const;

const aktif = $derived(appConfig.value?.model);
const aktifPreset = $derived(aktif?.provider ?? 'deepseek');

let provider = $state<string>('deepseek');
let baseUrl = $state('');
let model = $state('');
// Sinkronkan dari config saat pertama kali termuat / berubah.
let terakhirDisinkron = $state<string>('');

$effect(() => {
  const now = `${aktif?.provider ?? ''}|${aktif?.baseUrl ?? ''}|${aktif?.model ?? ''}`;
  if (aktif !== undefined && now !== terakhirDisinkron) {
    terakhirDisinkron = now;
    provider = aktif.provider;
    baseUrl = aktif.baseUrl;
    model = aktif.model;
  }
});

let value = $state('');
let saving = $state(false);
let saved = $state(false);
let error = $state<string | null>(null);

function pilihProvider(next: string): void {
  provider = next;
  const preset = PRESETS.find((p) => p.value === next);
  if (preset !== undefined && preset.url.length > 0) {
    baseUrl = preset.url;
  }
}

/** Target konfirmasi; dialog aplikasi menggantikan confirm() bawaan browser. */
let konfirmasiHapus = $state(false);

/** Hapus kunci dari keychain dan konfigurasi mesin. */
function hapusKunci(): void {
  konfirmasiHapus = true;
}

async function jalankanHapusKunci(): Promise<void> {
  saving = true;
  saved = false;
  error = null;
  try {
    await apiDelete<{ apiKeySet: boolean }>('/api/api-key');
    await refreshConfig();
    onSaved?.();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal menghapus kunci';
  } finally {
    saving = false;
  }
}

async function submit(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  if (saving) return;
  const url = baseUrl.trim();
  if (url.length === 0) {
    error = 'URL endpoint wajib diisi';
    return;
  }
  saving = true;
  saved = false;
  error = null;
  try {
    // 1) Simpan endpoint + model dulu supaya key langsung terikat ke tujuan benar.
    await apiPost<Record<string, string>, unknown>('/api/models', {
      provider: provider.trim(),
      model: model.trim(),
      baseUrl: url,
    });
    // 2) Simpan kunci bila diisi (boleh dikosongkan untuk hanya ganti endpoint).
    if (value.trim().length > 0) {
      await saveApiKey(value.trim());
      value = '';
    }
    await refreshConfig();
    saved = true;
    onSaved?.();
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal menyimpan';
  } finally {
    saving = false;
  }
}
</script>

<Card>
  <CardHeader>
    <div class="flex items-center justify-between">
      <CardTitle class="flex items-center gap-2">
        <KeyRound class="size-4 text-muted-foreground" />
        Provider dengan kunci API
      </CardTitle>
      <Badge
        variant={apiKeySet ? 'default' : 'outline'}
        class={apiKeySet ? 'bg-success/15 text-success' : ''}
      >
        {apiKeySet ? 'kunci tersimpan' : 'kunci belum diisi'}
      </Badge>
    </div>
  </CardHeader>

  <CardContent>
    <p class="mb-3 text-xs text-muted-foreground">
      Untuk provider yang memberi <strong>kunci API</strong> (mis. DeepSeek, OpenAI).
      Kalau akunmu memakai login akun/langganan, gunakan panel
      <strong>Provider dengan login akun</strong> di bawah.
    </p>
    <form class="flex flex-col gap-3" onsubmit={submit}>
      <div class="flex flex-col gap-1">
        <Label for="provider" class="text-sm">Provider</Label>
        <Select.Root type="single" value={provider} onValueChange={pilihProvider}>
          <Select.Trigger id="provider" class="h-8 w-full text-sm" aria-label="pilih provider">
            {PRESETS.find((p) => p.value === provider)?.label ?? provider}
          </Select.Trigger>
          <Select.Content>
            {#each PRESETS as preset (preset.value)}
              <Select.Item value={preset.value} label={preset.label}>{preset.label}</Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>

      <div class="flex flex-col gap-1">
        <Label for="base-url" class="text-sm">URL endpoint</Label>
        <Input
          id="base-url"
          bind:value={baseUrl}
          placeholder="https://api.deepseek.com/v1"
          class="font-mono text-sm"
          autocomplete="off"
        />
        <p class="text-xs text-muted-foreground">
          Alamat API provider. Kunci di bawah dikirim ke endpoint ini.
        </p>
      </div>

      <div class="flex flex-col gap-1">
        <Label for="model-id" class="text-sm">Model</Label>
        <Input
          id="model-id"
          bind:value={model}
          placeholder="deepseek-v4-flash"
          class="font-mono text-sm"
          autocomplete="off"
        />
      </div>

      <div class="flex flex-col gap-1">
        <Label for="api-key" class="text-sm">Kunci API</Label>
        <Input
          id="api-key"
          type="password"
          bind:value
          placeholder={apiKeySet ? 'biarkan kosong untuk mempertahankan kunci' : 'sk-…'}
          autocomplete="off"
          class="font-mono text-sm"
        />
        <p class="text-xs text-muted-foreground">
          Disimpan di {appConfig.value?.app.platform === 'win32'
            ? 'Credential Manager'
            : 'Keychain'} — tidak disimpan sebagai teks biasa.
        </p>
      </div>

      {#if aktif?.apiKeySource === 'dotenv' || aktif?.apiKeySource === 'env'}
        <p class="text-xs text-muted-foreground">
          Kunci saat ini berasal dari {aktif.apiKeySource === 'env'
            ? 'variabel lingkungan'
            : 'file .env mesin'}, bukan dari keychain aplikasi. Hapus di sana bila ingin
          memakai kunci lain.
        </p>
      {/if}
      {#if aktif !== undefined}
        <p class="text-xs text-muted-foreground">
          aktif: {aktif.provider} · {aktif.model}
        </p>
      {/if}

      <div class="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? 'Menyimpan…' : 'Simpan koneksi'}
        </Button>
        {#if apiKeySet}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onclick={() => void hapusKunci()}
          >
            Hapus kunci
          </Button>
        {/if}
      </div>

      {#if saved}
        <p class="text-xs text-success">Koneksi tersimpan.</p>
      {/if}
      {#if error}
        <p class="text-xs text-destructive">{error}</p>
      {/if}
    </form>
    <p class="mt-3 text-xs text-muted-foreground">
      Sentry Bot {appConfig.value?.app.version ?? ''} · {appConfig.value?.app.platform ?? ''}
    </p>
  </CardContent>
</Card>
<ConfirmDialog
  open={konfirmasiHapus}
  judul="Hapus kunci API?"
  pesan="Agent tidak bisa memanggil provider sampai kunci diisi lagi."
  labelKonfirmasi="Hapus"
  onKonfirmasi={() => void jalankanHapusKunci()}
  onBatal={() => (konfirmasiHapus = false)}
/>
