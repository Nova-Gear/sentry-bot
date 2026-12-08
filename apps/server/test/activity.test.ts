import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { addActivity, createSession, getSession } from '../src/store/session-store.ts';

/**
 * Activity harus bertahan di sesi, karena UI menampilkannya kembali setelah
 * reload. Ini regresi untuk bug "datanya dibuang".
 */
describe('session activity persistence', () => {
  const original = process.env['APPDATA'];
  const dir = mkdtempSync(join(tmpdir(), 'sentry-activity-'));
  process.env['APPDATA'] = dir;

  test('activity tersimpan dan terbaca kembali', () => {
    const session = createSession();
    addActivity(session.id, {
      id: 'call-1',
      kind: 'tool',
      title: 'terminal',
      detail: 'echo hi',
      status: 'running',
      at: Date.now(),
    });

    const read = getSession(session.id);
    expect(read?.activity.length).toBe(1);
    expect(read?.activity[0]?.title).toBe('terminal');
    expect(read?.activity[0]?.status).toBe('running');
  });

  test('sesi baru tidak membawa activity sesi lain', () => {
    const a = createSession();
    const b = createSession();
    addActivity(a.id, {
      id: 'x',
      kind: 'tool',
      title: 'fs',
      detail: null,
      status: 'ok',
      at: Date.now(),
    });
    expect(getSession(b.id)?.activity.length).toBe(0);
  });

  test('activity untuk sesi tidak dikenal tidak membuat file', () => {
    addActivity('tidak-ada-sesi', {
      id: 'y',
      kind: 'tool',
      title: 'nope',
      detail: null,
      status: 'ok',
      at: Date.now(),
    });
    expect(getSession('tidak-ada-sesi')).toBeNull();
  });

  test('bersihkan folder test', () => {
    rmSync(dir, { recursive: true, force: true });
    if (original === undefined) {
      delete process.env['APPDATA'];
    } else {
      process.env['APPDATA'] = original;
    }
    expect(true).toBe(true);
  });
});
