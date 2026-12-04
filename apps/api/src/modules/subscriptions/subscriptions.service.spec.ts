import { describe, expect, it } from 'vitest';
import {
  computeExtendedExpiration,
  generateSignedLicenseKey,
  verifySignedLicenseKeyFormat,
} from './subscriptions.service.js';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('SubscriptionsService license key crypto', () => {
  it('generates and verifies HMAC-signed FunPay key', () => {
    const key = generateSignedLicenseKey(30, 'pro', TEST_SECRET);
    const parsed = verifySignedLicenseKeyFormat(key, TEST_SECRET);
    expect(parsed.tier).toBe('pro');
    expect(parsed.durationDays).toBe(30);
  });

  it('rejects tampered key signature', () => {
    const key = generateSignedLicenseKey(30, 'pro', TEST_SECRET);
    const tampered = `${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`;
    expect(() => verifySignedLicenseKeyFormat(tampered, TEST_SECRET)).toThrow();
  });

  it('stacks duration onto active subscription expiration', () => {
    const now = new Date('2026-11-01T00:00:00Z');
    const current = new Date('2026-11-11T00:00:00Z');
    const next = computeExtendedExpiration(current, 30, now);
    expect(next.toISOString()).toBe('2026-12-11T00:00:00.000Z');
  });
});
