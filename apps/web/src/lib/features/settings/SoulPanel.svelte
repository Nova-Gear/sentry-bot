<script lang="ts">
  /**
   * SoulPanel — mengedit `SOUL.md` milik hermes.
   *
   * SOUL adalah persona yang benar-benar dipakai model (dibaca gateway saat
   * menyusun system prompt). Aplikasi tidak menyimpan salinannya: panel ini
   * hanya membaca dan menulis berkas hermes lewat `GET/POST /api/soul`.
   */
  import { onMount } from 'svelte';
  import { FileUp, ScrollText } from '@lucide/svelte';
  import { toast } from 'svelte-sonner';

  import { Button } from '$lib/components/ui/button';
  import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';

  import { apiGet, apiPost } from '../../api/client.ts';

  interface SoulIsi {
    readonly path: string;
    readonly text: string;
    readonly ada: boolean;
  }

  let isi = $state('');
  let asli = $state('');
  let path = $state('');
  let ada = $state(false);
  let busy = $state(false);
  let muat = $state(true);
  /** Nama berkas yang diimpor; null = sedang mengetik/menyunting manual. */
  let fileImpor = $state<string | null>(null);
  let inputFile = $state<HTMLInputElement | null>(null);

  const berubah = $derived(isi !== asli);

  async function baca(): Promise<void> {
    muat = true;
    try {
      const d = await apiGet<SoulIsi>('/api/soul');
      isi = d.text;
      asli = d.text;
      path = d.path;
      ada = d.ada;
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'gagal membaca SOUL.md');
    } finally {
      muat = false;
    }
  }

  async function simpan(): Promise<void> {
    busy = true;
    try {
      const d = await apiPost<{ text: string }, SoulIsi>('/api/soul', { text: isi });
      asli = d.text;
      ada = true;
      toast.success('SOUL.md tersimpan — berlaku pada pesan berikutnya');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'gagal menyimpan SOUL.md');
    } finally {
      busy = false;
    }
  }

  function batalkan(): void {
    isi = asli;
    fileImpor = null;
  }

  /**
   * Impor SOUL dari berkas `.md`/`.txt` — sama seperti impor persona sebelumnya.
   * Isinya langsung masuk ke editor; SOUL baru ditulis setelah menekan Simpan,
   * sehingga impor salah tidak langsung merusak persona yang sedang dipakai.
   */
  async function imporBerkas(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const berkas = input.files?.[0];
    input.value = '';
    if (!berkas) return;
    try {
      isi = await berkas.text();
      fileImpor = berkas.name;
      toast.success(`${berkas.name} dimuat — tekan Simpan untuk menerapkan`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'gagal membaca berkas');
    }
  }

  onMount(() => {
    void baca();
  });
</script>

<Card>
  <CardHeader>
    <CardTitle class="flex items-center gap-2">
      <ScrollText class="size-4 text-muted-foreground" />
      Persona (SOUL.md)
    </CardTitle>
  </CardHeader>
  <CardContent class="flex flex-col gap-3">
    <p class="text-xs text-muted-foreground">
      Persona dipakai langsung oleh model saat menyusun jawaban.
      <!-- Path lengkap disembunyikan di detail: user cukup tahu nama berkasnya. -->
      {#if path.length > 0}
        <span class="block text-[11px] opacity-70">
          disimpan sebagai <span class="font-mono">SOUL.md</span>
        </span>
      {/if}
    </p>

    {#if muat}
      <p class="text-xs text-muted-foreground">memuat…</p>
    {:else}
      {#if !ada}
        <p class="rounded-md border border-border/60 bg-muted/40 px-2 py-1.5 text-xs text-muted-foreground">
          SOUL.md belum ada. Isi lalu simpan untuk membuatnya.
        </p>
      {/if}
      <textarea
        class="min-h-64 w-full resize-y rounded-md border border-border bg-background p-2 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
        bind:value={isi}
        spellcheck="false"
        aria-label="isi SOUL.md"
      ></textarea>
      {#if fileImpor !== null}
        <p class="rounded-md border border-border/60 bg-muted/40 px-2 py-1.5 text-xs">
          Dimuat dari <span class="font-medium">{fileImpor}</span> —
          {isi.length.toLocaleString('id-ID')} karakter. Belum tersimpan.
        </p>
      {/if}
      <input
        type="file"
        accept=".md,.txt,text/markdown,text/plain"
        class="hidden"
        bind:this={inputFile}
        onchange={(e) => void imporBerkas(e)}
      />
      <div class="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy || !berubah} onclick={() => void simpan()}>
          {busy ? 'menyimpan…' : 'Simpan'}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy || !berubah} onclick={batalkan}>
          Batalkan
        </Button>
        <Button
          size="sm"
          variant="outline"
          class="gap-1.5"
          disabled={busy}
          onclick={() => inputFile?.click()}
        >
          <FileUp class="size-3.5" />
          Impor .md
        </Button>
        <span class="ml-auto text-xs text-muted-foreground">
          {isi.length.toLocaleString('id-ID')} karakter
          {#if berubah}<span class="text-amber-500"> · belum disimpan</span>{/if}
        </span>
      </div>
    {/if}
  </CardContent>
</Card>
