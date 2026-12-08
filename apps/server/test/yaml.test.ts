import { describe, expect, test } from 'bun:test';

import { toYaml } from '../src/util/yaml.ts';

describe('yaml writer', () => {
  test('menulis objek bersarang sebagai blok', () => {
    const yaml = toYaml({
      gateway: { api_server: { enabled: true, port: 8642 } },
    });
    expect(yaml).toContain('gateway:');
    expect(yaml).toContain('  api_server:');
    expect(yaml).toContain('    enabled: true');
    expect(yaml).toContain('    port: 8642');
  });

  test('mengutip string yang berisi spasi atau karakter khusus', () => {
    const yaml = toYaml({ url: 'https://api.deepseek.com/v1', empty: '', key: 'abc' });
    expect(yaml).toContain('url: "https://api.deepseek.com/v1"');
    expect(yaml).toContain('empty: ""');
    expect(yaml).toContain('key: abc');
  });

  test('melewati nilai undefined', () => {
    const yaml = toYaml({ ada: 1, hilang: undefined });
    expect(yaml).toContain('ada: 1');
    expect(yaml).not.toContain('hilang');
  });
});
