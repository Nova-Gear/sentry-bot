import { describe, expect, test } from 'bun:test';

import { respondApproval, startRun, streamRunEvents } from '../src/agent/run-client.ts';

/**
 * Server lokal yang meniru dua endpoint gateway:
 *  - POST /v1/runs            → { run_id }
 *  - GET  /v1/runs/:id/events → SSE
 *  - POST /v1/runs/:id/approval
 */
interface FakeOptions {
  readonly events?: readonly Record<string, unknown>[];
  readonly runResponse?: () => Response;
}

function fakeGateway(options: FakeOptions = {}) {
  const approvals: unknown[] = [];

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);

      if (url.pathname === '/v1/runs' && request.method === 'POST') {
        if (options.runResponse !== undefined) {
          return options.runResponse();
        }
        return Response.json({ run_id: 'run_abc' }, { status: 202 });
      }

      if (url.pathname === '/v1/runs/run_abc/events') {
        const body = new ReadableStream({
          start(controller) {
            const encoder = new TextEncoder();
            for (const event of options.events ?? []) {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
            }
            controller.close();
          },
        });
        return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
      }

      if (url.pathname === '/v1/runs/run_abc/approval') {
        approvals.push(await request.json());
        return Response.json({ ok: true });
      }

      return new Response('not found', { status: 404 });
    },
  });

  return { server, port: server.port ?? 0, approvals };
}

describe('run client', () => {
  test('startRun mengembalikan run_id', async () => {
    const fake = fakeGateway();
    const runId = await startRun({
      port: fake.port,
      apiKey: 'k',
      model: 'hermes-agent',
      previousResponseId: null,
      text: 'hai',
    });
    fake.server.stop(true);
    expect(runId).toBe('run_abc');
  });

  test('startRun melempar error bila HTTP gagal', async () => {
    const fake = fakeGateway({ runResponse: () => Response.json({ error: 'x' }, { status: 400 }) });
    await expect(
      startRun({
        port: fake.port,
        apiKey: 'k',
        model: 'm',
        previousResponseId: null,
        text: 'x',
      }),
    ).rejects.toThrow('gateway 400');
    fake.server.stop(true);
  });

  test('streamRunEvents memetakan teks, tool, dan approval', async () => {
    const fake = fakeGateway({
      events: [
        { event: 'message.delta', delta: 'halo' },
        { event: 'message.delta', delta: ' dunia' },
        { event: 'tool.started', tool: 'terminal', preview: '{"cmd":"ls"}', tool_call_id: 't1' },
        { event: 'tool.completed', tool: 'terminal', tool_call_id: 't1' },
        {
          event: 'approval.request',
          run_id: 'run_abc',
          tool: 'terminal',
          reason: 'perintah berbahaya',
          choices: ['once', 'deny'],
        },
      ],
    });

    const seen: string[] = [];
    await streamRunEvents({ port: fake.port, apiKey: 'k', runId: 'run_abc' }, (event) => {
      if (event.kind === 'text') {
        seen.push(`text:${event.delta}`);
      } else if (event.kind === 'tool-start') {
        seen.push(`start:${event.id}:${event.name}`);
      } else if (event.kind === 'tool-end') {
        seen.push(`end:${event.id}`);
      } else if (event.kind === 'approval') {
        seen.push(`approval:${event.tool}:${event.choices.join('|')}`);
      }
    });
    fake.server.stop(true);

    expect(seen).toEqual([
      'text:halo',
      'text: dunia',
      'start:t1:terminal',
      'end:t1',
      'approval:terminal:once|deny',
    ]);
  });

  test('approval membawa perintah dan deskripsi asli', async () => {
    const fake = fakeGateway({
      events: [
        {
          event: 'approval.request',
          run_id: 'run_abc',
          command: 'rm -rf /tmp/x',
          description: 'menghapus file secara paksa',
          choices: ['once', 'deny'],
        },
      ],
    });

    let reason = '';
    await streamRunEvents({ port: fake.port, apiKey: 'k', runId: 'run_abc' }, (event) => {
      if (event.kind === 'approval') {
        reason = event.reason;
      }
    });
    fake.server.stop(true);

    expect(reason).toContain('menghapus file secara paksa');
    expect(reason).toContain('$ rm -rf /tmp/x');
  });

  test('approval tanpa field known tetap memberi alasan default', async () => {
    const fake = fakeGateway({ events: [{ event: 'approval.request', run_id: 'r' }] });
    let reason = '';
    await streamRunEvents({ port: fake.port, apiKey: 'k', runId: 'run_abc' }, (event) => {
      if (event.kind === 'approval') {
        reason = event.reason;
      }
    });
    fake.server.stop(true);
    expect(reason).toContain('meminta izin');
  });

  test('respondApproval mengirim pilihan ke gateway', async () => {
    const fake = fakeGateway();
    await respondApproval({ port: fake.port, apiKey: 'k', runId: 'run_abc', choice: 'deny' });
    fake.server.stop(true);
    expect(fake.approvals[0]).toEqual({ choice: 'deny' });
  });

  test('respondApproval melempar error bila ditolak', async () => {
    const server = Bun.serve({
      port: 0,
      fetch: () => Response.json({ error: 'conflict' }, { status: 409 }),
    });
    await expect(
      respondApproval({ port: server.port ?? 0, apiKey: 'k', runId: 'r', choice: 'once' }),
    ).rejects.toThrow('409');
    server.stop(true);
  });
});
