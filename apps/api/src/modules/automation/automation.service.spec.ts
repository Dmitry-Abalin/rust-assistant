import { describe, expect, it } from 'vitest';
import { estimateUpkeepFromSnapshots, type StorageSnapshot } from './automation.service.js';

describe('estimateUpkeepFromSnapshots', () => {
  it('calculates multi-tick burn rate and 24h consumption accurately', () => {
    const t0 = 1_700_000_000_000;
    const snapshots: StorageSnapshot[] = [
      {
        ts: t0,
        protectionExpiry: 0,
        hasProtection: true,
        resources: { '-151838493': 10000, '-2099697608': 5000 },
      },
      {
        ts: t0 + 3_600_000, // +1 hour: wood -100, stone -250
        protectionExpiry: 0,
        hasProtection: true,
        resources: { '-151838493': 9900, '-2099697608': 4750 },
      },
      {
        ts: t0 + 7_200_000, // +2 hours: wood -100, stone -250
        protectionExpiry: 0,
        hasProtection: true,
        resources: { '-151838493': 9800, '-2099697608': 4500 },
      },
    ];

    const summary = estimateUpkeepFromSnapshots(snapshots, t0 + 7_200_000);
    expect(summary.source).toBe('burn_rate');
    expect(summary.sampleCount).toBe(3);

    const wood = summary.resources.find((r) => r.itemId === -151838493);
    const stone = summary.resources.find((r) => r.itemId === -2099697608);

    expect(wood?.hourlyRate).toBe(100);
    expect(wood?.dailyRate24h).toBe(2400);
    expect(wood?.hoursLeft).toBe(98);

    expect(stone?.hourlyRate).toBe(250);
    expect(stone?.dailyRate24h).toBe(6000);
    expect(stone?.hoursLeft).toBe(18);

    // Bottleneck is stone (18h)
    expect(summary.estimatedHoursLeft).toBe(18);
  });

  it('ignores refill ticks on a resource without breaking other resources', () => {
    const t0 = 1_700_000_000_000;
    const snapshots: StorageSnapshot[] = [
      {
        ts: t0,
        protectionExpiry: 0,
        hasProtection: true,
        resources: { '-151838493': 1000, '-2099697608': 2000 },
      },
      {
        ts: t0 + 3_600_000, // wood refilled to 5000, stone burned 200
        protectionExpiry: 0,
        hasProtection: true,
        resources: { '-151838493': 5000, '-2099697608': 1800 },
      },
      {
        ts: t0 + 7_200_000, // wood burned 100, stone burned 200
        protectionExpiry: 0,
        hasProtection: true,
        resources: { '-151838493': 4900, '-2099697608': 1600 },
      },
    ];

    const summary = estimateUpkeepFromSnapshots(snapshots, t0 + 7_200_000);
    const wood = summary.resources.find((r) => r.itemId === -151838493);
    const stone = summary.resources.find((r) => r.itemId === -2099697608);

    expect(wood?.hourlyRate).toBe(100);
    expect(stone?.hourlyRate).toBe(200);
    expect(summary.estimatedHoursLeft).toBe(8); // 1600 / 200
  });

  it('falls back to rustplus_expiry when only one snapshot exists', () => {
    const t0 = 1_700_000_000_000;
    const nowSec = Math.floor(t0 / 1000);
    const summary = estimateUpkeepFromSnapshots(
      [
        {
          ts: t0,
          protectionExpiry: nowSec + 3600 * 5,
          hasProtection: true,
          resources: { '-151838493': 500 },
        },
      ],
      t0,
    );

    expect(summary.source).toBe('rustplus_expiry');
    expect(summary.estimatedHoursLeft).toBe(5);
  });
});
