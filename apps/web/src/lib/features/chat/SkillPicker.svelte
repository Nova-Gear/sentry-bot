<script lang="ts">
  /**
   * SkillPicker — menampilkan skill milik hermes.
   *
   * Skills dikelola hermes (`hermes skills install/list`) dan **selalu aktif**
   * di sana; tidak ada konsep "aktifkan per sesi". Aplikasi hanya membaca
   * daftarnya lewat `GET /api/hermes/skills` untuk ditampilkan, tanpa menyimpan
   * salinan sendiri.
   */
  import { Search, Sparkles } from '@lucide/svelte';

  import { Button } from '$lib/components/ui/button';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';

  import { apiGet } from '../../api/client.ts';

  interface Skill {
    readonly name: string;
    readonly description: string;
    readonly category: string | null;
  }

  let skills = $state<readonly Skill[]>([]);
  let offline = $state(false);
  let cari = $state('');

  const tersaring = $derived(
    cari.trim().length === 0
      ? skills
      : skills.filter(
          (s) =>
            s.name.toLowerCase().includes(cari.toLowerCase()) ||
            s.description.toLowerCase().includes(cari.toLowerCase()),
        ),
  );

  const label = $derived(
    offline ? 'Skill (offline)' : skills.length > 0 ? `${skills.length} skill` : 'Skill',
  );

  async function muat(): Promise<void> {
    try {
      const d = await apiGet<{ skills: readonly Skill[]; offline: boolean }>('/api/hermes/skills');
      skills = d.skills;
      offline = d.offline;
    } catch {
      offline = true;
    }
  }

  $effect(() => {
    void muat();
  });
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant="ghost"
        size="sm"
        class="max-w-32 shrink-0 gap-1.5 text-muted-foreground"
        aria-label="skill: {label}"
        title="Skill aktif di hermes"
      >
        <Sparkles class="size-3.5 shrink-0" />
        <span class="truncate text-xs">{label}</span>
      </Button>
    {/snippet}
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="end" class="w-80">
    <DropdownMenu.Label class="text-xs text-muted-foreground">
      skill aktif di hermes
    </DropdownMenu.Label>

    <div class="flex items-center gap-1.5 px-2 pb-1">
      <Search class="size-3.5 text-muted-foreground" />
      <input
        class="w-full bg-transparent text-xs outline-none"
        placeholder="cari skill…"
        bind:value={cari}
      />
    </div>

    <div class="max-h-72 overflow-y-auto">
      {#each tersaring as s (s.name)}
        <div class="flex flex-col gap-0.5 rounded px-2 py-1.5 hover:bg-muted/50">
          <span class="flex items-center gap-2 text-xs font-medium">
            {s.name}
            {#if s.category !== null}
              <span class="rounded bg-muted px-1 text-[10px] text-muted-foreground"
                >{s.category}</span
              >
            {/if}
          </span>
          {#if s.description.length > 0}
            <span class="text-xs text-muted-foreground">{s.description}</span>
          {/if}
        </div>
      {/each}
      {#if tersaring.length === 0}
        <p class="px-2 py-1.5 text-xs text-muted-foreground">
          {offline
            ? 'Gateway hermes tidak aktif — skill belum bisa dibaca.'
            : 'Tidak ada skill yang cocok.'}
        </p>
      {/if}
    </div>
  </DropdownMenu.Content>
</DropdownMenu.Root>
