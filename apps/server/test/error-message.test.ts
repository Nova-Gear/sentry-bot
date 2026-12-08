import { describe, expect, test } from 'bun:test';

import { humanizeError } from '../src/agent/error-message.ts';

describe('humanizeError', () => {
  test('memberi petunjuk untuk 403 banned dari DeepSeek', () => {
    const raw =
      "Error code: 403 - {'error': {'message': 'Your account has been banned for violating our Terms of Service', 'type': 'permission_error'}}";
    const result = humanizeError(raw);
    expect(result).toContain('403');
    expect(result).toContain('banned');
    expect(result.length).toBeLessThan(600);
  });

  test('memberi petunjuk untuk API key ditolak', () => {
    const result = humanizeError('gateway 401: {"error":{"message":"invalid_api_key"}}');
    expect(result).toContain('API key ditolak');
  });

  test('memberi petunjuk untuk kredit habis', () => {
    const result = humanizeError('Error code: 402 - {"error":{"message":"insufficient credits"}}');
    expect(result).toContain('kredit');
  });

  test('membersihkan whitespace berlebih', () => {
    expect(humanizeError('gagal\n\n  koneksi   putus')).toBe('gagal koneksi putus');
  });

  test('memotong pesan yang sangat panjang', () => {
    const long = `Error code: 500 - {"error":{"message":"${'x'.repeat(1000)}"}}`;
    expect(humanizeError(long).length).toBeLessThan(600);
  });
});
