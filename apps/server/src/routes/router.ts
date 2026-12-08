/**
 * Router HTTP.
 *
 * Hanya file ini yang tahu daftar endpoint. Handler-nya kecil dan tinggal di
 * file terpisah (routes/*). Ini menjaga KISS: peta API terbaca di satu tempat.
 *
 * Catatan: satu path bisa punya beberapa method (mis. GET/POST/DELETE
 * `/api/session`), jadi pencarian method HARUS setelah semua path dibandingkan.
 * Menolak terlalu dini di route pertama yang path-nya cocok adalah bug.
 */

import { getGateway } from '../store/runtime.ts';
import { isBusy } from '../ws/chat-dispatcher.ts';
import * as agentCustomRoute from './agent-custom-route.ts';
import * as agentRoute from './agent-route.ts';
import * as apiKeyRoute from './apikey-route.ts';
import * as compactRoute from './compact-route.ts';
import * as folderRoute from './folder-route.ts';
import { getConfig } from './config-route.ts';
import * as fileRoute from './file-route.ts';
import * as installRoute from './install-route.ts';
import * as mcpRoute from './mcp-route.ts';
import * as modelRoute from './model-route.ts';
import * as oauthRoute from './oauth-route.ts';
import * as personaRoute from './persona-route.ts';
import { badRequest, notFound, ok } from './respond.ts';
import * as sessionRoute from './session-route.ts';
import * as pluginRoute from './plugin-route.ts';
import * as shellRoute from './shell-route.ts';
import * as skillRoute from './skill-route.ts';
import * as subagentRoute from './subagent-route.ts';
import * as testRoute from './test-connection-route.ts';
import * as worktreeRoute from './worktree-route.ts';
import * as workspaceRoute from './workspace-route.ts';

type Handler = (request: Request, url: URL) => Response | Promise<Response>;

interface Route {
  readonly method: 'GET' | 'POST' | 'DELETE';
  readonly path: string;
  readonly handler: Handler;
}

const routes: readonly Route[] = [
  {
    method: 'GET',
    path: '/api/health',
    handler: () => {
      const g = getGateway();
      return ok({
        status: 'ok',
        // `busy` dipakai klien/uji untuk tahu kapan boleh mengirim pesan lagi.
        busy: isBusy(),
        gateway: g === null ? null : { status: g.status, error: g.error },
      });
    },
  },
  { method: 'GET', path: '/api/config', handler: () => getConfig() },
  { method: 'GET', path: '/api/api-key', handler: () => apiKeyRoute.status() },
  { method: 'DELETE', path: '/api/api-key', handler: () => apiKeyRoute.remove() },
  { method: 'POST', path: '/api/api-key', handler: (request) => apiKeyRoute.save(request) },
  { method: 'GET', path: '/api/sessions', handler: () => sessionRoute.list() },
  { method: 'GET', path: '/api/session', handler: (_request, url) => sessionRoute.detail(url) },
  { method: 'POST', path: '/api/session', handler: () => sessionRoute.create() },
  { method: 'POST', path: '/api/session/undo', handler: (_request, url) => sessionRoute.undo(url) },
  { method: 'POST', path: '/api/session/redo', handler: (_request, url) => sessionRoute.redo(url) },
  {
    method: 'POST',
    path: '/api/session/compact',
    handler: (request) => compactRoute.compact(request),
  },
  {
    method: 'POST',
    path: '/api/session/activate',
    handler: (_request, url) => sessionRoute.activate(url),
  },
  { method: 'DELETE', path: '/api/session', handler: (_request, url) => sessionRoute.remove(url) },
  {
    method: 'POST',
    path: '/api/upload',
    handler: (request, url) => fileRoute.upload(request, url),
  },
  { method: 'GET', path: '/api/folders', handler: (_request, url) => folderRoute.folders(url) },
  { method: 'GET', path: '/api/files/search', handler: (_request, url) => folderRoute.cari(url) },
  { method: 'POST', path: '/api/folders', handler: (request) => folderRoute.buatFolder(request) },
  { method: 'GET', path: '/api/files', handler: (_request, url) => fileRoute.files(url) },
  { method: 'POST', path: '/api/files', handler: (request) => fileRoute.save(request) },
  {
    method: 'GET',
    path: '/api/workdir',
    handler: (_request, url) => workspaceRoute.getWorkdir(url),
  },
  {
    method: 'POST',
    path: '/api/workdir',
    handler: (request, url) => workspaceRoute.setWorkdir(request, url),
  },
  { method: 'GET', path: '/api/diff', handler: (_request, url) => workspaceRoute.diff(url) },
  { method: 'GET', path: '/api/models', handler: () => modelRoute.list() },
  { method: 'POST', path: '/api/models', handler: (request) => modelRoute.change(request) },
  {
    method: 'POST',
    path: '/api/models/custom',
    handler: (request) => modelRoute.setCustom(request),
  },
  { method: 'GET', path: '/api/thinking', handler: () => modelRoute.getThinking() },
  { method: 'POST', path: '/api/thinking', handler: (request) => modelRoute.setThinking(request) },
  { method: 'GET', path: '/api/install-hermes', handler: () => installRoute.status() },
  { method: 'POST', path: '/api/install-hermes', handler: () => installRoute.start() },
  { method: 'POST', path: '/api/install-hermes/cancel', handler: () => installRoute.cancel() },
  { method: 'GET', path: '/api/oauth', handler: () => oauthRoute.status() },
  { method: 'POST', path: '/api/oauth/start', handler: (request) => oauthRoute.start(request) },
  { method: 'POST', path: '/api/oauth/cancel', handler: () => oauthRoute.cancel() },
  { method: 'POST', path: '/api/agent', handler: (request) => agentRoute.update(request) },
  { method: 'GET', path: '/api/worktree', handler: (_request, url) => worktreeRoute.list(url) },
  {
    method: 'POST',
    path: '/api/worktree',
    handler: (request, url) => worktreeRoute.buat(request, url),
  },
  { method: 'DELETE', path: '/api/worktree', handler: (_request, url) => worktreeRoute.hapus(url) },
  { method: 'GET', path: '/api/subagents', handler: (_request, url) => subagentRoute.list(url) },
  {
    method: 'POST',
    path: '/api/subagents/run',
    handler: (request) => subagentRoute.jalankan(request),
  },
  { method: 'GET', path: '/api/shell', handler: (_request, url) => shellRoute.info(url) },
  { method: 'POST', path: '/api/shell', handler: (request) => shellRoute.jalankan(request) },
  { method: 'GET', path: '/api/plugins', handler: (_request, url) => pluginRoute.list(url) },
  { method: 'POST', path: '/api/plugins', handler: (request) => pluginRoute.simpan(request) },
  {
    method: 'POST',
    path: '/api/plugins/active',
    handler: (request, url) => pluginRoute.aktif(request, url),
  },
  { method: 'DELETE', path: '/api/plugins', handler: (_request, url) => pluginRoute.hapus(url) },
  { method: 'GET', path: '/api/skills', handler: (_request, url) => skillRoute.list(url) },
  { method: 'POST', path: '/api/skills', handler: (request) => skillRoute.simpan(request) },
  {
    method: 'POST',
    path: '/api/skills/active',
    handler: (request, url) => skillRoute.aktif(request, url),
  },
  { method: 'DELETE', path: '/api/skills', handler: (_request, url) => skillRoute.hapus(url) },
  { method: 'GET', path: '/api/agents', handler: (_request, url) => agentCustomRoute.list(url) },
  { method: 'POST', path: '/api/agents', handler: (request) => agentCustomRoute.simpan(request) },
  {
    method: 'POST',
    path: '/api/agents/active',
    handler: (request, url) => agentCustomRoute.aktif(request, url),
  },
  { method: 'DELETE', path: '/api/agents', handler: (_request, url) => agentCustomRoute.hapus(url) },
  { method: 'POST', path: '/api/test-connection', handler: (request) => testRoute.test(request) },
  { method: 'GET', path: '/api/mcp', handler: () => mcpRoute.list() },
  { method: 'POST', path: '/api/mcp', handler: (request) => mcpRoute.add(request) },
  { method: 'POST', path: '/api/mcp/import', handler: (request) => mcpRoute.importJson(request) },
  { method: 'DELETE', path: '/api/mcp', handler: (_request, url) => mcpRoute.remove(url) },
  { method: 'GET', path: '/api/personas', handler: () => personaRoute.list() },
  { method: 'POST', path: '/api/personas', handler: (request) => personaRoute.create(request) },
  {
    method: 'POST',
    path: '/api/personas/update',
    handler: (request) => personaRoute.update(request),
  },
  {
    method: 'POST',
    path: '/api/personas/default',
    handler: (request) => personaRoute.setDefault(request),
  },
  {
    method: 'POST',
    path: '/api/personas/active',
    handler: (request, url) => personaRoute.activate(request, url),
  },
  { method: 'DELETE', path: '/api/personas', handler: (_request, url) => personaRoute.remove(url) },
];

export async function handleHttp(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();

  const samePath = routes.filter((route) => route.path === url.pathname);
  if (samePath.length === 0) {
    return notFound(`Route ${url.pathname}`);
  }

  const matched = samePath.find((route) => route.method === method);
  if (matched === undefined) {
    const allowed = samePath.map((route) => route.method).join(', ');
    return badRequest(`Metode ${method} tidak didukung untuk ${url.pathname}. Gunakan: ${allowed}`);
  }

  return matched.handler(request, url);
}
