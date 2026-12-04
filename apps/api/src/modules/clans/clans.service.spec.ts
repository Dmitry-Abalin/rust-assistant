import { describe, expect, it } from 'vitest';
import { computeActivityHeatmap } from './clans.service.js';

describe('computeActivityHeatmap', () => {
  it('returns an empty 7x24 matrix when there are no sessions', () => {
    const { matrix, maxValue } = computeActivityHeatmap([], 14, new Date('2026-11-28T12:00:00Z'));
    expect(matrix).toHaveLength(7);
    for (const row of matrix) {
      expect(row).toHaveLength(24);
      expect(row.every((v) => v === 0)).toBe(true);
    }
    expect(maxValue).toBe(0);
  });

  it('buckets multi-hour sessions across hour and day boundaries in UTC', () => {
    // 2026-11-23 is Monday (isoDay = 0)
    const now = new Date('2026-11-28T12:00:00Z');
    const { matrix, maxValue } = computeActivityHeatmap(
      [
        {
          joinedAt: new Date('2026-11-23T23:30:00Z'), // Mon 23:30 (30m)
          leftAt: new Date('2026-11-24T01:15:00Z'), // Tue 00:00-01:00 (60m), Tue 01:00-01:15 (15m)
        },
      ],
      14,
      now,
    );

    expect(matrix[0]![23]).toBe(30); // Monday 23:xx
    expect(matrix[1]![0]).toBe(60); // Tuesday 00:xx
    expect(matrix[1]![1]).toBe(15); // Tuesday 01:xx
    expect(maxValue).toBe(60);
  });

  it('clamps sessions to the trailing days window and handles open sessions', () => {
    const now = new Date('2026-11-28T10:30:00Z'); // Saturday (isoDay = 5)
    const { matrix } = computeActivityHeatmap(
      [
        {
          joinedAt: new Date('2026-11-28T10:00:00Z'),
          leftAt: null, // open session up to `now` -> 30m at Sat 10:xx
        },
        {
          joinedAt: new Date('2026-10-01T08:00:00Z'),
          leftAt: new Date('2026-10-01T09:00:00Z'), // outside 7-day window
        },
      ],
      7,
      now,
    );

    expect(matrix[5]![10]).toBe(30);
    // October session must not be counted
    expect(matrix[3]![8]).toBe(0);
  });
});
