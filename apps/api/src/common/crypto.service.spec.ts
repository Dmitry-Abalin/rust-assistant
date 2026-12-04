import { describe, expect, it } from 'vitest';
import { CryptoService } from './crypto.service.js';

describe('CryptoService (AES-256-GCM)', () => {
  it('encrypts and decrypts secrets with unique 12-byte nonces', () => {
    const crypto = new CryptoService();
    const secret = 'super-secret-rustplus-player-token-12345';

    const first = crypto.encrypt(secret);
    const second = crypto.encrypt(secret);

    expect(first.nonce).toHaveLength(12);
    expect(second.nonce).toHaveLength(12);
    expect(first.nonce.equals(second.nonce)).toBe(false);
    expect(crypto.decrypt(first.ciphertext, first.nonce)).toBe(secret);
    expect(crypto.decrypt(second.ciphertext, second.nonce)).toBe(secret);
  });

  it('throws when ciphertext is tampered with', () => {
    const crypto = new CryptoService();
    const { ciphertext, nonce } = crypto.encrypt('token');
    ciphertext[0] = (ciphertext[0] ?? 0) ^ 0xff;
    expect(() => crypto.decrypt(ciphertext, nonce)).toThrow();
  });
});
