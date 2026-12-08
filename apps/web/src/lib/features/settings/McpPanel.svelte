<script lang="ts">
import { Plug, Trash2 } from '@lucide/svelte';
import { onMount } from 'svelte';

import { Badge } from '$lib/components/ui/badge';
import { Button } from '$lib/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';
import { Input } from '$lib/components/ui/input';
import { Label } from '$lib/components/ui/label';
import * as Select from '$lib/components/ui/select';
import { Switch } from '$lib/components/ui/switch';
import { Textarea } from '$lib/components/ui/textarea';

interface McpServer {
  readonly name: string;
  readonly transport: 'stdio' | 'http';
  readonly command?: string;
  readonly args?: readonly string[];
  readonly url?: string;
  readonly trust: 'full' | 'untrusted';
}

let servers = $state<readonly McpServer[]>([]);
let name = $state('');
let transport = $state<'stdio' | 'http'>('stdio');
let command = $state('');
let args = $state('');
let url = $state('');
let requireApproval = $state(true);
let busy = $state(false);
let error = $state<string | null>(null);
let jsonMode = $state(false);
let jsonText = $state('');

const JSON_CONTOH = `{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/path/folder"]
    }
  }
}`;

interface JsonServer {
  command?: string;
  args?: string[];
  url?: string;
  type?: string;
  env?: Record<string, string>;
}

/** Muat daftar server MCP dari server. */
async function load(): Promise<void> {
  const res = await fetch('/api/mcp', { headers: { Accept: 'application/json' } });
  const body = (await res.json()) as { ok: boolean; data?: { servers: McpServer[] } };
  if (body.ok && body.data) servers = body.data.servers;
}

/** Tambah satu atau beberapa server dari blok JSON gaya `mcpServers`. */
async function addFromJson(): Promise<void> {
  busy = true;
  error = null;
  try {
    // Parsing dilakukan server agar format MCP standar (termasuk `env`)
    // didukung dengan benar; browser hanya mengirim teks apa adanya.
    const res = await fetch('/api/mcp/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        json: jsonText,
        trust: requireApproval ? 'untrusted' : 'full',
      }),
    });
    const body = (await res.json()) as {
      ok: boolean;
      error?: string;
      data?: { servers: McpServer[]; ditambah: string[] };
    };
    if (!body.ok) throw new Error(body.error ?? 'gagal mengimpor');
    if (body.data) servers = body.data.servers;
    jsonText = '';
    jsonMode = false;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal mengimpor JSON';
  } finally {
    busy = false;
  }
}

async function add(): Promise<void> {
  busy = true;
  error = null;
  try {
    const parsedArgs = args
      .split(/\s+/)
      .map((item) => item.trim())
      .filter(Boolean);

    const res = await fetch('/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        transport,
        command,
        url,
        args: parsedArgs,
        trust: requireApproval ? 'untrusted' : 'full',
      }),
    });
    const body = (await res.json()) as { ok: boolean; error?: string };
    if (!body.ok) throw new Error(body.error ?? 'gagal menambah server');
    name = '';
    command = '';
    args = '';
    url = '';
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal menambah';
  } finally {
    await load().catch(() => undefined);
    busy = false;
  }
}

async function remove(serverName: string): Promise<void> {
  busy = true;
  error = null;
  try {
    const res = await fetch(`/api/mcp?name=${encodeURIComponent(serverName)}`, {
      method: 'DELETE',
    });
    const body = (await res.json()) as { ok: boolean; error?: string };
    if (!body.ok) throw new Error(body.error ?? 'gagal menghapus');
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'gagal menghapus';
  } finally {
    await load().catch(() => undefined);
    busy = false;
  }
}

onMount(() => {
  void load().catch(() => undefined);
});
</script>

<Card>
  <CardHeader>
    <div class="flex items-center justify-between">
      <CardTitle class="flex items-center gap-2 text-base font-semibold">
        <Plug class="size-4 text-muted-foreground" />
        Server MCP
      </CardTitle>
      <Badge variant="outline" class="font-mono">{servers.length}</Badge>
    </div>
  </CardHeader>

  <CardContent class="flex flex-col gap-3">
    {#if error}
      <p class="text-xs text-destructive">{error}</p>
    {/if}

    {#if servers.length === 0}
      <p class="text-xs text-muted-foreground">
        belum ada server MCP. tambahkan untuk memberi agent tool tambahan.
      </p>
    {:else}
      <ul class="flex flex-col gap-1.5">
        {#each servers as server (server.name)}
          <li
            class="flex items-center gap-2 rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5"
          >
            <div class="flex min-w-0 flex-1 flex-col">
              <div class="flex items-center gap-1.5">
                <span class="truncate text-xs font-medium">{server.name}</span>
                <Badge variant="outline" class="h-4 px-1 font-mono text-xs">
                  {server.transport}
                </Badge>
                {#if server.trust === 'untrusted'}
                  <Badge variant="outline" class="h-4 px-1 text-xs text-primary">
                    perlu izin
                  </Badge>
                {/if}
              </div>
              <code class="truncate text-xs text-muted-foreground">
                {server.transport === 'http'
                  ? server.url
                  : `${server.command ?? ''} ${(server.args ?? []).join(' ')}`}
              </code>
            </div>
            <Button
              variant="ghost"
              size="icon"
              class="size-7 text-muted-foreground hover:text-destructive"
              aria-label="hapus {server.name}"
              disabled={busy}
              onclick={() => void remove(server.name)}
            >
              <Trash2 class="size-3.5" />
            </Button>
          </li>
        {/each}
      </ul>
    {/if}

    <div class="flex flex-col gap-2 rounded-md border border-border/60 p-2.5">
      <div class="flex items-center justify-between">
        <p class="text-sm font-medium">Tambah server MCP</p>
        <Button variant="ghost" size="sm" class="h-6 px-2 text-xs" onclick={() => (jsonText = JSON_CONTOH)}>
          isi contoh
        </Button>
      </div>
      <p class="-mt-1 text-xs text-muted-foreground">
        Tempel konfigurasi JSON dari dokumentasi server MCP. Formatnya sama persis
        dengan yang biasa dipakai di klien lain — tidak perlu mengisi apa pun secara manual.
      </p>

      <Label for="mcp-json" class="text-xs">Konfigurasi JSON</Label>
      <Textarea
        id="mcp-json"
        bind:value={jsonText}
        placeholder={JSON_CONTOH}
        rows={9}
        class="font-mono text-xs"
      />
      <label class="flex items-center gap-2 text-xs text-muted-foreground">
        <input type="checkbox" bind:checked={requireApproval} />
        Minta persetujuan sebelum tool dijalankan
      </label>
      <Button size="sm" disabled={busy || jsonText.trim().length === 0} onclick={() => void addFromJson()}>
        {busy ? 'Menyimpan…' : 'Simpan'}
      </Button>
      {#if error}
        <p class="text-xs text-destructive">{error}</p>
      {/if}
    </div>
  </CardContent>
</Card>
