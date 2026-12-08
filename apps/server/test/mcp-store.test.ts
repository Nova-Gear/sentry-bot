import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  addServer,
  isValidServerName,
  listServers,
  McpError,
  removeServer,
} from '../src/store/mcp-store.ts';
import { hermesConfigPath, writeHermesConfig } from '../src/store/model-store.ts';

const MODEL = {
  provider: 'deepseek',
  model: 'deepseek-v4-flash',
  baseUrl: 'https://api.deepseek.com/v1',
  maxTokens: 16_384,
  thinking: 'medium',
};

describe('mcp store', () => {
  const original = process.env['SENTRY_BOT_HERMES_HOME'];
  const dir = mkdtempSync(join(tmpdir(), 'sentry-mcp-'));
  process.env['SENTRY_BOT_HERMES_HOME'] = dir;

  test('validasi nama server', () => {
    expect(isValidServerName('codebase_memory')).toBe(true);
    expect(isValidServerName('my-server')).toBe(true);
    expect(isValidServerName('bad name')).toBe(false);
    expect(isValidServerName('')).toBe(false);
    expect(isValidServerName('a'.repeat(65))).toBe(false);
  });

  test('menambah server stdio lalu membacanya kembali', () => {
    const servers = addServer(
      { name: 'fs', transport: 'stdio', command: 'npx', args: ['-y', 'mcp-fs'] },
      MODEL,
    );
    expect(servers.some((server) => server.name === 'fs')).toBe(true);

    const read = listServers().find((server) => server.name === 'fs');
    expect(read?.transport).toBe('stdio');
    expect(read?.command).toBe('npx');
    expect(read?.args).toEqual(['-y', 'mcp-fs']);
  });

  test('menambah server HTTP', () => {
    addServer({ name: 'remote', transport: 'http', url: 'https://mcp.example.com/sse' }, MODEL);
    const read = listServers().find((server) => server.name === 'remote');
    expect(read?.transport).toBe('http');
    expect(read?.url).toBe('https://mcp.example.com/sse');
  });

  test('menolak URL tanpa skema http', () => {
    expect(() => addServer({ name: 'bad', transport: 'http', url: 'ftp://x' }, MODEL)).toThrow(
      McpError,
    );
  });

  test('menolak stdio tanpa command', () => {
    expect(() => addServer({ name: 'bad2', transport: 'stdio' }, MODEL)).toThrow('Command wajib');
  });

  test('mengganti server dengan nama sama tidak menduplikasi', () => {
    addServer({ name: 'fs', transport: 'stdio', command: 'node', args: ['srv.js'] }, MODEL);
    const matches = listServers().filter((server) => server.name === 'fs');
    expect(matches.length).toBe(1);
    expect(matches[0]?.command).toBe('node');
  });

  test('menghapus server', () => {
    const servers = removeServer('remote', MODEL);
    expect(servers.some((server) => server.name === 'remote')).toBe(false);
  });

  test('menghapus server yang tidak ada melempar error', () => {
    expect(() => removeServer('tidak-ada', MODEL)).toThrow('tidak ditemukan');
  });

  test('PENTING: ganti model tidak menghapus server MCP', () => {
    addServer({ name: 'keepme', transport: 'stdio', command: 'echo' }, MODEL);
    writeHermesConfig({ ...MODEL, model: 'deepseek-v4-pro', thinking: 'high' });

    const servers = listServers();
    expect(servers.some((server) => server.name === 'keepme')).toBe(true);

    const content = readFileSync(hermesConfigPath(), 'utf-8');
    expect(content).toContain('mcp_servers');
    expect(content).toContain('keepme');
    expect(content).toContain('deepseek-v4-pro');
  });

  test('bersihkan folder test', () => {
    rmSync(dir, { recursive: true, force: true });
    if (original === undefined) {
      delete process.env['SENTRY_BOT_HERMES_HOME'];
    } else {
      process.env['SENTRY_BOT_HERMES_HOME'] = original;
    }
    expect(true).toBe(true);
  });
});
