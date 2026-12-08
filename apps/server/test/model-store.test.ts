import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  findPreset,
  isThinkingLevel,
  MODEL_PRESETS,
  readHermesConfig,
  writeHermesConfig,
} from '../src/store/model-store.ts';

/**
 * Config ditulis ke `$SENTRY_BOT_HERMES_HOME/config.yaml`. Test mengarahkan
 * variabel itu ke folder sementara, jadi config user tidak tersentuh.
 */
describe('hermes config store', () => {
  const original = process.env['SENTRY_BOT_HERMES_HOME'];
  const dir = mkdtempSync(join(tmpdir(), 'sentry-model-'));
  process.env['SENTRY_BOT_HERMES_HOME'] = dir;

  test('menulis lalu membaca kembali model + thinking', () => {
    writeHermesConfig({
      provider: 'deepseek',
      model: 'deepseek-v4-flash',
      baseUrl: 'https://api.deepseek.com/v1',
      maxTokens: 16_384,
      thinking: 'high',
    });

    expect(readHermesConfig()).toEqual({
      provider: 'deepseek',
      model: 'deepseek-v4-flash',
      baseUrl: 'https://api.deepseek.com/v1',
      thinking: 'high',
      // KEPUTUSAN KEAMANAN: approval harus manual, bukan `smart` (LLM).
      approvalMode: 'manual',
    });
  });

  test('ganti provider menimpa config lama', () => {
    writeHermesConfig({
      provider: 'openai',
      model: 'gpt-4o',
      baseUrl: 'https://api.openai.com/v1',
      maxTokens: 8_192,
      thinking: 'low',
    });
    const read = readHermesConfig();
    expect(read?.provider).toBe('openai');
    expect(read?.thinking).toBe('low');
  });

  test('menolak provider/model kosong', () => {
    expect(() =>
      writeHermesConfig({ provider: '', model: 'x', baseUrl: '', maxTokens: 1, thinking: 'low' }),
    ).toThrow();
    expect(() =>
      writeHermesConfig({ provider: 'x', model: '', baseUrl: '', maxTokens: 1, thinking: 'low' }),
    ).toThrow();
  });

  test('menolak level thinking yang tidak dikenal', () => {
    expect(() =>
      writeHermesConfig({
        provider: 'x',
        model: 'y',
        baseUrl: '',
        maxTokens: 1,
        thinking: 'super-tinggi' as never,
      }),
    ).toThrow('tidak dikenal');
  });

  test('semua level thinking valid diterima', () => {
    for (const level of ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'] as const) {
      expect(isThinkingLevel(level)).toBe(true);
    }
    expect(isThinkingLevel('extreme')).toBe(false);
  });

  test('endpoint kustom tersimpan sebagai provider custom', () => {
    writeHermesConfig({
      provider: 'custom',
      model: 'llama-3.3-70b',
      baseUrl: 'http://127.0.0.1:11434/v1',
      maxTokens: 4_096,
      thinking: 'medium',
    });
    const read = readHermesConfig();
    expect(read?.provider).toBe('custom');
    expect(read?.baseUrl).toBe('http://127.0.0.1:11434/v1');
  });

  test('findPreset mengenali model bawaan', () => {
    expect(findPreset('deepseek', 'deepseek-v4-pro')?.label).toBe('DeepSeek V4 Pro');
    expect(findPreset('nope', 'nope')).toBeUndefined();
  });

  test('semua preset punya baseUrl https', () => {
    for (const preset of MODEL_PRESETS) {
      expect(preset.baseUrl.startsWith('https://')).toBe(true);
    }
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
