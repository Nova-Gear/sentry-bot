<script lang="ts">
  /**
   * ConfirmDialog — konfirmasi tindakan destruktif memakai dialog aplikasi.
   *
   * Sebelumnya beberapa tempat memakai `confirm()` bawaan browser, yang di
   * aplikasi desktop muncul sebagai dialog browser (tidak bergaya, di luar
   * kendali tampilan, dan terasa bukan bagian aplikasi). Komponen ini memberi
   * konfirmasi yang sama tetapi memakai Dialog milik aplikasi.
   */
  import { AlertTriangle } from '@lucide/svelte';

  import { Button } from '$lib/components/ui/button';
  import * as Dialog from '$lib/components/ui/dialog';

  interface Props {
    open?: boolean;
    judul: string;
    /** Penjelasan akibat tindakan; boleh kosong. */
    pesan?: string;
    labelKonfirmasi?: string;
    /** Gaya tombol konfirmasi; `danger` untuk tindakan yang menghapus data. */
    bahaya?: boolean;
    onKonfirmasi: () => void;
    onBatal?: () => void;
  }

  let {
    open = $bindable(false),
    judul,
    pesan = '',
    labelKonfirmasi = 'Lanjutkan',
    bahaya = true,
    onKonfirmasi,
    onBatal,
  }: Props = $props();

  function batal(): void {
    open = false;
    onBatal?.();
  }

  function konfirmasi(): void {
    open = false;
    onKonfirmasi();
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="sm:max-w-sm">
    <Dialog.Header>
      <Dialog.Title class="flex items-center gap-2">
        {#if bahaya}
          <AlertTriangle class="size-4 text-destructive" />
        {/if}
        {judul}
      </Dialog.Title>
      {#if pesan.length > 0}
        <Dialog.Description class="whitespace-pre-wrap">{pesan}</Dialog.Description>
      {/if}
    </Dialog.Header>
    <Dialog.Footer class="gap-2">
      <Button variant="outline" onclick={batal}>Batal</Button>
      <Button
        variant={bahaya ? 'destructive' : 'default'}
        onclick={konfirmasi}
      >
        {labelKonfirmasi}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
