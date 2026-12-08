<script lang="ts">
/**
 * SkillPicker — mengaktifkan skill untuk sesi aktif.
 *
 * Skill = berkas `SKILL.md` (format OpenCode). Instruksinya disuntikkan ke
 * system prompt saat skill diaktifkan, sehingga model mengikuti prosedur tersebut.
 */
import { Check, Sparkles } from '@lucide/svelte';

import { Button } from '$lib/components/ui/button';
import * as DropdownMenu from '$lib/components/ui/dropdown-menu';

import { apiGet, apiPost } from '../../api/client.ts';
import { chat } from '../../stores/chat.svelte.ts';

interface Skill {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly source: 'global' | 'project';
}

let skills = $state<readonly Skill[]>([]);
let aktif = $state<readonly string[]>([]);
let busy = $state(false);
let galat = $state<string | null>(null);

const label = $derived(aktif.length === 0 ? 'Skill' : `${aktif.length} skill`);

async function muat(): Promise<void> {
  try {
    const q = chat.activeId === null ? '' : `?session=${encodeURIComponent(chat.activeId)}`;
    const d = await apiGet<{ skills: readonly Skill[]; active: readonly string[] }>(
      `/api/skills${q}`,
    );
    skills = d.skills;
    aktif = d.active;
  } catch {
    // biarkan kosong
  }
}

async function toggle(id: string): Promise<void> {
  if (chat.activeId === null) {
    galat = 'Buat chat dulu';
    return;
  }
  busy = true;
  galat = null;
  const baru = aktif.includes(id) ? aktif.filter((x) => x !== id) : [...aktif, id];
  try {
    await apiPost<{ skillIds: readonly string[] }, unknown>(
      `/api/skills/active?session=${encodeURIComponent(chat.activeId)}`,
      { skillIds: baru },
    );
    aktif = baru;
  } catch (cause) {
    galat = cause instanceof Error ? cause.message : 'gagal mengubah skill';
  } finally {
    busy = false;
  }
}

$effect(() => {
  void chat.activeId;
  void muat();
});
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant="outline"
        size="sm"
        class="max-w-32 gap-1.5 {aktif.length > 0 ? 'border-primary/60 text-primary' : ''}"
        aria-label="skill: {label}"
        title="Skill aktif untuk sesi ini"
      >
        <Sparkles class="size-3.5 shrink-0" />
        <span class="truncate text-xs">{busy ? '…' : label}</span>
      </Button>
    {/snippet}
  </DropdownMenu.Trigger>

  <DropdownMenu.Content align="end" class="w-72">
    <DropdownMenu.Label class="text-xs text-muted-foreground">skill</DropdownMenu.Label>
    {#each skills as s (s.id)}
      <DropdownMenu.Item disabled={busy} onSelect={() => void toggle(s.id)} class="flex flex-col items-start gap-0.5">
        <span class="flex w-full items-center gap-2">
          <span class={aktif.includes(s.id) ? 'font-medium text-primary' : ''}>{s.name}</span>
          {#if s.source === 'project'}
            <span class="rounded bg-muted px-1 text-[10px] text-muted-foreground">proyek</span>
          {/if}
          {#if aktif.includes(s.id)}<Check class="ml-auto size-3.5" />{/if}
        </span>
        {#if s.description.length > 0}
          <span class="text-xs text-muted-foreground">{s.description}</span>
        {/if}
      </DropdownMenu.Item>
    {/each}
    {#if skills.length === 0}
      <p class="px-2 py-1.5 text-xs text-muted-foreground">
        Belum ada skill. Tambahkan <code>skills/&lt;nama&gt;/SKILL.md</code>.
      </p>
    {/if}
    {#if galat !== null}
      <p class="px-2 py-1.5 text-xs text-destructive">{galat}</p>
    {/if}
  </DropdownMenu.Content>
</DropdownMenu.Root>
