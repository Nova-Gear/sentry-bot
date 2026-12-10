<script lang="ts">
import {
  FolderTree,
  MoreVertical,
  PanelLeft,
  Settings,
  Sparkles,
  TerminalSquare,
} from '@lucide/svelte';
import { ModeWatcher, mode, setMode } from 'mode-watcher';
import { onMount } from 'svelte';
import { Button } from '$lib/components/ui/button';
import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
import { Separator } from '$lib/components/ui/separator';
import * as Sheet from '$lib/components/ui/sheet';
import * as Sidebar from '$lib/components/ui/sidebar';
import { Toaster } from '$lib/components/ui/sonner';
import * as Tooltip from '$lib/components/ui/tooltip';
import { X } from '@lucide/svelte';
import ActivityPanel from './lib/features/chat/ActivityPanel.svelte';
import ApprovalDialog from './lib/features/chat/ApprovalDialog.svelte';
import ChatPanel from './lib/features/chat/ChatPanel.svelte';
import Composer from './lib/features/chat/Composer.svelte';
import KonteksBadge from './lib/features/chat/KonteksBadge.svelte';
import ModelPicker from './lib/features/chat/ModelPicker.svelte';
import SkillPicker from './lib/features/chat/SkillPicker.svelte';
import TodoPanel from './lib/features/chat/TodoPanel.svelte';
import ModePicker from './lib/features/chat/ModePicker.svelte';
import NewChatDialog from './lib/features/chat/NewChatDialog.svelte';
import ProjectPicker from './lib/features/chat/ProjectPicker.svelte';
import SettingsPicker from './lib/features/chat/SettingsPicker.svelte';
import ThinkingPicker from './lib/features/chat/ThinkingPicker.svelte';
import DiffPanel from './lib/features/files/DiffPanel.svelte';
import FileBrowser from './lib/features/files/FileBrowser.svelte';
import FileEditor from './lib/features/files/FileEditor.svelte';
import SessionSidebar from './lib/features/session/Sidebar.svelte';
import AgentPanel from './lib/features/settings/AgentPanel.svelte';
import ApiKeyPanel from './lib/features/settings/ApiKeyPanel.svelte';
import EnginePanel from './lib/features/settings/EnginePanel.svelte';
import McpPanel from './lib/features/settings/McpPanel.svelte';
import WorktreePanel from './lib/features/settings/WorktreePanel.svelte';
import OAuthPanel from './lib/features/settings/OAuthPanel.svelte';
import SoulPanel from './lib/features/settings/SoulPanel.svelte';
import ThemePanel from './lib/features/settings/ThemePanel.svelte';
import SetupWizard from './lib/features/setup/SetupWizard.svelte';
import TerminalPanel from './lib/features/terminal/TerminalPanel.svelte';
import { appConfig, refreshConfig, watchGateway } from './lib/stores/app-config.svelte.ts';
import {
  chat,
  clearError,
  deleteSession,
  jalankanShell,
  redoLastTurn,
  undoLastTurn,
  initChat,
  openSession,
  refreshSessions,
  pinSession,
  sendMessage,
  startNewChat,
  stopGeneration,
} from './lib/stores/chat.svelte.ts';

let stopWatch: (() => void) | null = null;
let showWizard = $state(false);
let showNewChat = $state(false);
/** Folder kerja sesi aktif (bukan default aplikasi) untuk saran `@file`. */
let workdirAktif = $state<string | null>(null);
/**
 * Ringkasan sesi dari hermes: biaya, token, jumlah tool.
 * Sumbernya `GET /api/session/hermes` (diteruskan dari /api/sessions/{id}).
 */
let infoSesi = $state<{
  estimated_cost_usd?: number;
  input_tokens?: number;
  output_tokens?: number;
  tool_call_count?: number;
} | null>(null);
/** Jumlah subagent sesi ini (dihitung hermes dari parent_session_id). */
let subagentSesi = $state(0);
/** Ambil ringkasan sesi (biaya, token, tool) dari hermes. */
async function muatInfoSesi(id: string): Promise<void> {
  try {
    const r = await fetch(`/api/session/hermes?id=${encodeURIComponent(id)}`, {
      headers: { Accept: 'application/json' },
    });
    const b = (await r.json()) as { ok: boolean; data?: { hermesInfo?: typeof infoSesi } };
    // Jangan timpa bila sesi sudah berganti saat permintaan berjalan.
    if (chat.activeId !== id) return;
    infoSesi = b.ok && b.data?.hermesInfo ? b.data.hermesInfo : null;
    subagentSesi = (b.data as { subagent?: number } | undefined)?.subagent ?? 0;
  } catch {
    infoSesi = null;
  }
}

$effect(() => {
  const id = chat.activeId;
  if (id === null) {
    workdirAktif = null;
    return;
  }
  void fetch(`/api/workdir?session=${encodeURIComponent(id)}`, { headers: { Accept: 'application/json' } })
    .then((r) => r.json())
    .then((b: { ok: boolean; data?: { workdir: string } }) => {
      workdirAktif = b.ok && b.data ? b.data.workdir : null;
    })
    .catch(() => (workdirAktif = null));
  void muatInfoSesi(id);
});

let pesanSistem = $state<string | null>(null);

/** Jalankan slash command dari composer. */
function jalankanCommand(perintah: string): void {
  pesanSistem = null;
  switch (perintah) {
    case '/new':
      showNewChat = true;
      break;
    case '/compact':
      // Pemadatan konteks milik hermes (`compression` di config.yaml: mulai
      // pada 40% penuh, sasaran 20%, menjaga 20 pesan terakhir). Aplikasi ini
      // tidak punya mekanisme compact sendiri.
      pesanSistem =
        'Pemadatan konteks berjalan otomatis saat percakapan makin panjang.';
      break;
    case '/models':
      showSettings = true;
      break;
    case '/undo':
      void undoLastTurn()
        .then((h) => (pesanSistem = `Dibatalkan ${h.dibuang} pesan. Gunakan /redo untuk mengembalikan.`))
        .catch((c: unknown) => (pesanSistem = c instanceof Error ? c.message : 'Gagal membatalkan'));
      break;
    case '/redo':
      void redoLastTurn()
        .then((h) => (pesanSistem = `Dikembalikan ${h.dikembalikan} pesan.`))
        .catch((c: unknown) => (pesanSistem = c instanceof Error ? c.message : 'Gagal mengembalikan'));
      break;
    case '/clear':
      pesanSistem = null;
      break;
    case '/help':
      pesanSistem =
        'Perintah: /new, /compact, /models, /undo, /redo, /clear, /help.';
      break;
    default:
      pesanSistem = `Perintah "${perintah}" tidak dikenal.`;
  }
}
let showSettings = $state(false);
let showTerminal = $state(false);
let showFiles = $state(false);
let diffPath = $state<string | null>(null);
let fileRefresh = $state(0);

onMount(() => {
  void refreshConfig().then(() => (stopWatch = watchGateway()));
  const unsubscribe = initChat();
  void refreshSessions();
  return () => {
    unsubscribe();
    stopWatch?.();
  };
});
</script>

<div class="flex h-svh flex-col overflow-hidden">
  <!-- Aplikasi desktop: sidebar selalu mode desktop, tidak pernah Sheet mobile. -->
  <Sidebar.Provider class="min-h-0 flex-1 overflow-hidden" defaultOpen mobileBreakpoint={0}>
    <SessionSidebar
      sessions={chat.sessions}
      activeId={chat.activeId}
      defaultWorkdir={appConfig.value?.workdir}
      onNew={() => (showNewChat = true)}
      onSelect={(id) => void openSession(id)}
      onDelete={(id) => void deleteSession(id)}
      onPin={(id, pinned) => void pinSession(id, pinned)}
      onOpenFiles={() => (showFiles = !showFiles)}
      onOpenTerminal={() => (showTerminal = !showTerminal)}
    />

    <Sidebar.Inset class="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      <section class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header
        class="@container flex min-w-0 items-center justify-between gap-2 border-b border-border/70 px-4 py-2"
      >
        <div class="flex min-w-0 items-center gap-2">
          <Sidebar.Trigger class="shrink-0">
            <PanelLeft class="size-4" />
            <span class="sr-only">buka sidebar</span>
          </Sidebar.Trigger>
          <h1 class="hidden min-w-0 truncate whitespace-nowrap @sm:block">Sentry Bot</h1>
        </div>

        <div class="flex min-w-0 shrink items-center justify-end gap-1.5">
          <!-- Header sengaja minimal (pola OpenCode): hanya identitas sesi dan
               pengaturan. Mode/model/thinking ada di bawah composer, dekat
               tempat mengetik. -->
          <KonteksBadge messages={chat.messages} />
          {#if infoSesi !== null}
            <!-- Ringkasan sesi dari hermes (GAP.md §1): biaya & token. -->
            <span
              class="hidden shrink-0 items-center gap-2 font-mono text-[11px] text-muted-foreground @md:flex"
              title={`${(infoSesi.output_tokens ?? 0).toLocaleString('id-ID')} token keluaran · ${infoSesi.tool_call_count ?? 0} tool call`}
            >
              {#if (infoSesi.estimated_cost_usd ?? 0) > 0}
                <span>${(infoSesi.estimated_cost_usd ?? 0).toFixed(4)}</span>
              {/if}
              {#if (infoSesi.input_tokens ?? 0) > 0}
                <span class="opacity-60">{(infoSesi.input_tokens ?? 0).toLocaleString('id-ID')}→{(infoSesi.output_tokens ?? 0).toLocaleString('id-ID')}</span>
              {/if}
              {#if subagentSesi > 0}
                <!-- GAP.md P2: subagent hanya bisa dihitung, bukan timeline. -->
                <span class="opacity-60">{subagentSesi} subagent</span>
              {/if}
            </span>
          {/if}
          <ProjectPicker />
          <Tooltip.Provider>
            <Tooltip.Root>
              <Tooltip.Trigger>
                {#snippet child({ props })}
                  <Button
                    {...props}
                    variant="ghost"
                    size="icon"
                    aria-label="pengaturan"
                    onclick={() => (showSettings = !showSettings)}
                  >
                    <Settings class="size-4" />
                  </Button>
                {/snippet}
              </Tooltip.Trigger>
              <Tooltip.Content side="bottom">Pengaturan</Tooltip.Content>
            </Tooltip.Root>
          </Tooltip.Provider>
        </div>
      </header>

      {#if chat.error}
        <div
          class="flex items-center justify-between gap-2 border-b border-destructive/40 bg-destructive/15 px-4 py-2 text-sm"
          role="alert"
        >
          <span class="min-w-0 break-words">{chat.error}</span>
          <Button variant="link" size="sm" class="shrink-0 text-muted-foreground" onclick={clearError}>
            tutup
          </Button>
        </div>
      {/if}

      <!-- LAYOUT.md §2/§5: kanvas sesi dibatasi 744px (--container-session)
           agar tepi composer sejajar dengan linimasa. -->
      <div class="mx-auto flex min-h-0 w-full max-w-[744px] flex-1 flex-col overflow-hidden">
        <ChatPanel
          messages={chat.messages}
          busy={chat.busy}
          activity={chat.activity}
          onOpenFile={(path) => (diffPath = path)}
        />
        <ActivityPanel items={chat.activity} />
      </div>

      <TodoPanel />
      {#if pesanSistem}
        <div class="mx-4 mb-1 rounded-md border border-border/60 bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
          {pesanSistem}
        </div>
      {/if}
      <Composer
        onCommand={jalankanCommand}
        workdir={workdirAktif}
        busy={chat.busy}
        onSend={async (text, attachments) => {
          // `!perintah` = shell mode (OpenCode): jalankan langsung, tanpa model.
          if (text.startsWith('!') && attachments.length === 0) {
            const cmd = text.slice(1).trim();
            if (cmd.length === 0) {
              throw new Error('Tulis perintah setelah "!"');
            }
            await jalankanShell(cmd);
            return;
          }
          await sendMessage(text, attachments);
        }}
        onStop={() => stopGeneration()}
      >
        {#snippet controls()}
          <SkillPicker />
          <ModePicker />
          <ModelPicker />
          <ThinkingPicker />
        {/snippet}
      </Composer>
      </section>
      <!-- Status bar berada DI DALAM Sidebar.Inset (kolom konten, bukan selebar
           layar) sehingga sidebar di kiri tetap penuh dan tidak tertutup. -->
    </Sidebar.Inset>
  </Sidebar.Provider>

  <!-- Panel kerja (file/terminal) memakai Sheet shadcn: membuka di atas chat,
       tidak menghimpit kolom percakapan dan tidak mengubah sidebar. -->
  <Sheet.Root bind:open={showSettings}>
    <Sheet.Content
      side="right"
      class="w-[min(92vw,32rem)] max-w-none gap-0 p-0"
      aria-describedby={undefined}
    >
      <Sheet.Title class="sr-only">pengaturan</Sheet.Title>
      <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 [&>*]:shrink-0">
        <button
          type="button"
          class="flex items-center justify-between rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-left text-sm hover:bg-muted/50"
          onclick={() => {
            showSettings = false;
            showWizard = true;
          }}
        >
          <span class="flex items-center gap-2">
            <Sparkles class="size-4 text-muted-foreground" />
            Jalankan setup wizard
          </span>
          <span class="text-xs text-muted-foreground">provider, kunci, model, uji</span>
        </button>
        <!-- Dikelompokkan seperti config harness (model -> agent -> tool -> tampilan)
             agar urutan tidak acak dan dua panel provider tidak berjauhan. -->
        <section class="flex flex-col gap-3" aria-labelledby="grup-model">
          <h2 id="grup-model" class="text-sm font-semibold text-muted-foreground">Model &amp; Provider</h2>
          <ApiKeyPanel
            apiKeySet={appConfig.value?.model.apiKeySet ?? false}
            onSaved={() => (showSettings = true)}
          />
          <OAuthPanel />
        </section>

        <section class="flex flex-col gap-3" aria-labelledby="grup-agent">
          <h2 id="grup-agent" class="text-sm font-semibold text-muted-foreground">Agent</h2>
          <SoulPanel />
          <EnginePanel />
          <AgentPanel />
        </section>

        <section class="flex flex-col gap-3" aria-labelledby="grup-tool">
          <h2 id="grup-tool" class="text-sm font-semibold text-muted-foreground">Tool &amp; Integrasi</h2>
          <McpPanel />
          <WorktreePanel />
        </section>

        <section class="flex flex-col gap-3" aria-labelledby="grup-tampilan">
          <h2 id="grup-tampilan" class="text-sm font-semibold text-muted-foreground">Tampilan</h2>
          <ThemePanel />
        </section>
      </div>
    </Sheet.Content>
  </Sheet.Root>

  <Sheet.Root bind:open={showFiles}>
    <Sheet.Content
      side="right"
      class="w-[min(92vw,34rem)] max-w-none gap-0 p-0"
      showCloseButton={false}
      aria-describedby={undefined}
    >
      <Sheet.Title class="sr-only">file workspace</Sheet.Title>
      <!-- Header sama seperti panel editor: judul mengisi, tombol tutup ikut
           header. Sebelumnya X bawaan sheet mengambang absolut di atas judul. -->
      <div class="flex w-full shrink-0 items-start gap-2 border-b border-border/70 bg-muted/30 p-4">
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <span class="text-[15px] font-[530] leading-5">File workspace</span>
          <span class="truncate text-[13px] leading-4 text-muted-foreground">{workdirAktif ?? 'folder kerja sesi'}</span>
        </div>
        <Button variant="ghost-faint" size="icon-copy" class="shrink-0" aria-label="tutup" onclick={() => (showFiles = false)}>
          <X class="size-3.5" />
        </Button>
      </div>
      <div class="min-h-0 flex-1 overflow-auto">
        {#key fileRefresh}
          <FileBrowser onOpenFile={(path) => (diffPath = path)} />
        {/key}
      </div>
    </Sheet.Content>
  </Sheet.Root>

  <Sheet.Root open={diffPath !== null} onOpenChange={(open) => { if (!open) diffPath = null; }}>
    <Sheet.Content side="right" class="w-[min(92vw,46rem)] max-w-none gap-0 p-0" showCloseButton={false} aria-describedby={undefined}>
      <Sheet.Title class="sr-only">editor file</Sheet.Title>
      <div class="flex min-h-0 flex-1 flex-col overflow-auto [&>*]:shrink-0">
        {#if diffPath !== null}
          <!-- Satu panel, satu judul berkas. Sebelumnya FileEditor dan DiffPanel
               masing-masing menggambar header sendiri (path + tombol tutup),
               sehingga terbaca seperti dua panel bertumpuk. -->
          <!-- Header mengikuti OpenCode (packages/ui/src/overlays/dialog):
                 flex row, judul flex-1 min-w-0, tombol tutup sebagai ANAK
                 header — bukan elemen absolut yang bisa menimpa judul. -->
          <div class="flex w-full shrink-0 items-start gap-2 border-b border-border/70 bg-muted/30 p-4">
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <span class="truncate text-[15px] font-[530] leading-5" title={diffPath}>
                {diffPath.split('/').pop() ?? diffPath}
              </span>
              <span class="truncate text-[13px] leading-4 text-muted-foreground"
                >{diffPath.includes('/uploads/') ? 'lampiran' : 'berkas'}</span
              >
            </div>
            <Button
              variant="ghost-faint"
              size="icon-copy"
              class="shrink-0"
              aria-label="tutup"
              onclick={() => (diffPath = null)}
            >
              <X class="size-3.5" />
            </Button>
          </div>
          <FileEditor path={diffPath} onSaved={() => (fileRefresh += 1)} />
          {#key fileRefresh}
            <DiffPanel path={diffPath} />
          {/key}
        {/if}
      </div>
    </Sheet.Content>
  </Sheet.Root>

  <Sheet.Root bind:open={showTerminal}>
    <Sheet.Content side="bottom" class="h-[min(60vh,32rem)] gap-0 p-0" aria-describedby={undefined}>
      <Sheet.Title class="sr-only">terminal</Sheet.Title>
      <TerminalPanel />
    </Sheet.Content>
  </Sheet.Root>

</div>

<ApprovalDialog />
<SetupWizard bind:open={showWizard} />
<NewChatDialog bind:open={showNewChat} />
<ModeWatcher defaultMode="dark" />
<Toaster />
