import { describe, expect, it } from 'vitest';
import { analyzeRaidTarget, calculateRaidPlan, estimateDecayRemainingSeconds } from './tools.service.js';

describe('ToolsService pure calculations', () => {
  it('finds optimal hybrid combo for stone wall (1 C4 + 1 Satchel + ExpAmmo or 2 C4)', () => {
    const res = analyzeRaidTarget({ targetId: 'stone_wall', hp: 500, side: 'soft', players: 2 });
    expect(res.bestCombo).not.toBeNull();
    expect(res.bestCombo!.sulfur).toBeLessThanOrEqual(5600);
    // Soft side stone wall jackhammer = 1 tool, 0 repairs, 25s / 2 players = 13s
    const jack = res.meleeTools.find((t) => t.id === 'jackhammer');
    expect(jack?.available).toBe(true);
    expect(jack?.repairs).toBe(0);
  });

  it('calculates combined raid plan in rockets', () => {
    const plan = calculateRaidPlan(
      [
        { targetId: 'stone_wall', count: 2 },
        { targetId: 'metal_door', count: 1 },
      ],
      'rockets',
    );
    expect(plan.totalQuantity).toBe(10); // 4*2 + 2*1
    expect(plan.sulfur).toBe(14_000);
  });

  it('estimates decay remaining seconds proportionally to HP', () => {
    const est = estimateDecayRemainingSeconds('stone', 250);
    expect(est.maxHp).toBe(500);
    expect(est.remainingSeconds).toBe(9_000);
  });
});
