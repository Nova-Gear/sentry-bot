<script lang="ts">
import { ShieldAlert } from '@lucide/svelte';
import type { ApprovalChoiceValue } from '@sentry-bot/shared-types';
import { Button } from '$lib/components/ui/button';

import { chat, respondApproval } from '../../stores/chat.svelte.ts';

let sending = $state(false);

const labels: Record<ApprovalChoiceValue, string> = {
  once: 'izinkan sekali',
  session: 'izinkan sesi ini',
  always: 'selalu izinkan',
  deny: 'tolak',
};

async function choose(choice: ApprovalChoiceValue): Promise<void> {
  const request = chat.approval;
  if (request === null || sending) {
    return;
  }
  sending = true;
  try {
    await respondApproval(request.runId, choice);
  } finally {
    sending = false;
  }
}
</script>

{#if chat.approval}
  {@const request = chat.approval}
  <div
    class="fixed inset-0 z-100 grid place-items-center bg-black/60 backdrop-blur-sm"
    role="alertdialog"
    aria-modal="true"
    aria-label="izin tool"
  >
    <div class="flex w-[min(560px,92vw)] flex-col gap-3 rounded-xl border border-border bg-card p-6 shadow-2xl">
      <div class="flex items-center gap-2">
        <ShieldAlert class="size-5 text-primary" />
        <h2 class="text-base font-semibold">Agent minta izin</h2>
      </div>

      <p class="font-mono text-xs text-ring">{request.tool}</p>

      <pre
        class="max-h-50 overflow-auto rounded-md bg-background p-3 font-mono text-xs whitespace-pre-wrap">{request.reason}</pre>

      <div class="mt-1 flex flex-wrap justify-end gap-2">
        {#each request.choices as choice (choice)}
          <Button
            variant={choice === 'deny' ? 'outline' : choice === 'once' ? 'default' : 'secondary'}
            size="sm"
            class={choice === 'deny' ? 'border-destructive text-destructive hover:bg-destructive/10' : ''}
            disabled={sending}
            onclick={() => void choose(choice)}
          >
            {labels[choice]}
          </Button>
        {/each}
      </div>
    </div>
  </div>
{/if}
