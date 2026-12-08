import { describe, expect, test } from 'bun:test';

import { installHint } from '../src/agent/hermes-engine.ts';
import { isWindows } from '../src/platform.ts';

describe('hermes engine', () => {
  test('installHint menyebut metode instalasi resmi, bukan pip', () => {
    const hint = installHint();
    expect(hint).not.toContain('pip install');
    expect(hint).toContain('hermes-agent.nousresearch.com');
  });

  test('installHint memilih script sesuai platform', () => {
    const hint = installHint();
    expect(hint).toContain(isWindows ? 'install.ps1' : 'install.sh');
  });
});
