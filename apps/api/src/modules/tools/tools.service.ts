import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { and, asc, type Database, decayTimers, eq, inArray, lte, userServers, users } from '@rust-saas/db';
import { PubSubChannels } from '@rust-saas/shared-types';
import type { Redis } from 'ioredis';
import { DB_TOKEN, REDIS_TOKEN } from '../../infra/infra.module.js';

export type RaidMethod = 'rockets' | 'c4' | 'satchel' | 'explosive_ammo';
export type BuildingMaterial = 'twig' | 'wood' | 'stone' | 'metal' | 'hqm';

export interface RaidTargetSpec {
  id: string;
  name: string;
  category: 'Стены' | 'Двери' | 'Ограждения';
  maxHp: number;
  hasSoftSide: boolean;
  c4Damage: number;
  rocketDamage: number;
  satchelDamage: number;
  expAmmoDamage: number;
  beancanDamage: number;
  propaneTankDamage: number;
  propaneCatapultDamage: number;
  softJackhammerDmg: number;
  softPickaxeDmg: number;
  softIcepickDmg: number;
  softHatchetDmg: number;
  softAxeDmg: number;
  softSwordDmg: number;
  softKnifeDmg: number;
  softSpearDmg: number;
  hardPickaxeDmg: number;
  hardHatchetDmg: number;
}

export interface ExplosiveMethodSpec {
  id: 'c4' | 'rocket' | 'satchel' | 'expammo' | 'propane' | 'beancan';
  name: string;
  description: string;
  sulfurPerUnit: number;
  gunpowderPerUnit: number;
  lgfPerUnit: number;
  timePerUnit: number;
}

export const EXPLOSIVE_METHODS: readonly ExplosiveMethodSpec[] = [
  { id: 'c4', name: 'C4 (Таймерная взрывчатка)', description: '2 200 серы · 1 000 пороха · 60 ТНК · 20 сек', sulfurPerUnit: 2200, gunpowderPerUnit: 1000, lgfPerUnit: 60, timePerUnit: 20 },
  { id: 'rocket', name: 'Обычная ракета', description: '1 400 серы · 650 пороха · 30 ТНК · 15 сек', sulfurPerUnit: 1400, gunpowderPerUnit: 650, lgfPerUnit: 30, timePerUnit: 15 },
  { id: 'satchel', name: 'Сумка с зарядами (Сатчель)', description: '480 серы · 240 пороха · 10 сек', sulfurPerUnit: 480, gunpowderPerUnit: 240, lgfPerUnit: 0, timePerUnit: 10 },
  { id: 'expammo', name: 'Разрывные патроны 5.56', description: '25 серы · 10 пороха за 1 шт · SAR/AK', sulfurPerUnit: 25, gunpowderPerUnit: 10, lgfPerUnit: 0, timePerUnit: 0 },
  { id: 'propane', name: 'Пропановая бомба (Размещённая)', description: '900 серы · 450 пороха · 20 ТНК · 15 сек', sulfurPerUnit: 900, gunpowderPerUnit: 450, lgfPerUnit: 20, timePerUnit: 15 },
  { id: 'beancan', name: 'Бобовая граната', description: '120 серы · 60 пороха · Непредсказуемый', sulfurPerUnit: 120, gunpowderPerUnit: 60, lgfPerUnit: 0, timePerUnit: 7 },
];

// Exact stats ported from D:\Programs\RustTweaker\fork\RustCompanionApp.cs (rusthelp.com)
export const RAID_TARGETS: readonly RaidTargetSpec[] = [
  {
    id: 'wood_wall', name: 'Деревянная стена', category: 'Стены', maxHp: 250, hasSoftSide: true,
    c4Damage: 250, rocketDamage: 125, satchelDamage: 83.4, expAmmoDamage: 5.32, beancanDamage: 19.24,
    propaneTankDamage: 125, propaneCatapultDamage: 125,
    softJackhammerDmg: 25, softPickaxeDmg: 1.0, softIcepickDmg: 0, softHatchetDmg: 1.25, softAxeDmg: 1.6,
    softSwordDmg: 1.5, softKnifeDmg: 0.4, softSpearDmg: 0.85, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'stone_wall', name: 'Каменная стена', category: 'Стены', maxHp: 500, hasSoftSide: true,
    c4Damage: 275, rocketDamage: 125, satchelDamage: 50, expAmmoDamage: 2.703, beancanDamage: 10.87,
    propaneTankDamage: 71.43, propaneCatapultDamage: 125,
    softJackhammerDmg: 500, softPickaxeDmg: 1.2, softIcepickDmg: 1.6, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0.35, hardPickaxeDmg: 0.14, hardHatchetDmg: 0,
  },
  {
    id: 'metal_wall', name: 'Металлическая стена', category: 'Стены', maxHp: 1000, hasSoftSide: true,
    c4Damage: 275, rocketDamage: 125, satchelDamage: 43.5, expAmmoDamage: 2.5, beancanDamage: 8.93,
    propaneTankDamage: 76.93, propaneCatapultDamage: 125,
    softJackhammerDmg: 120, softPickaxeDmg: 0.35, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'hqm_wall', name: 'МВК стена (Бронированная)', category: 'Стены', maxHp: 2000, hasSoftSide: true,
    c4Damage: 275, rocketDamage: 133.34, satchelDamage: 43.5, expAmmoDamage: 2.504, beancanDamage: 8.97,
    propaneTankDamage: 80.0, propaneCatapultDamage: 133.34,
    softJackhammerDmg: 60, softPickaxeDmg: 0.15, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'wood_door', name: 'Деревянная дверь', category: 'Двери', maxHp: 200, hasSoftSide: false,
    c4Damage: 200, rocketDamage: 200, satchelDamage: 100, expAmmoDamage: 12.5, beancanDamage: 33.34,
    propaneTankDamage: 200, propaneCatapultDamage: 200,
    softJackhammerDmg: 0, softPickaxeDmg: 2.0, softIcepickDmg: 0, softHatchetDmg: 2.5, softAxeDmg: 3.0,
    softSwordDmg: 2.7, softKnifeDmg: 0, softSpearDmg: 1.2, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'metal_door', name: 'Железная дверь', category: 'Двери', maxHp: 250, hasSoftSide: false,
    c4Damage: 250, rocketDamage: 125, satchelDamage: 62.5, expAmmoDamage: 4.0, beancanDamage: 13.9,
    propaneTankDamage: 125, propaneCatapultDamage: 125,
    softJackhammerDmg: 70, softPickaxeDmg: 0.4, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'garage_door', name: 'Гаражная дверь', category: 'Двери', maxHp: 600, hasSoftSide: false,
    c4Damage: 300, rocketDamage: 200, satchelDamage: 66.7, expAmmoDamage: 4.0, beancanDamage: 14.3,
    propaneTankDamage: 120, propaneCatapultDamage: 200,
    softJackhammerDmg: 85, softPickaxeDmg: 0.45, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'armored_door', name: 'Бронированная дверь (МВК)', category: 'Двери', maxHp: 1000, hasSoftSide: false,
    c4Damage: 333.34, rocketDamage: 200, satchelDamage: 66.7, expAmmoDamage: 4.0, beancanDamage: 14.5,
    propaneTankDamage: 125, propaneCatapultDamage: 200,
    softJackhammerDmg: 90, softPickaxeDmg: 0, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'ladder_hatch', name: 'Люк со стремянкой', category: 'Двери', maxHp: 250, hasSoftSide: false,
    c4Damage: 250, rocketDamage: 125, satchelDamage: 62.5, expAmmoDamage: 4.0, beancanDamage: 13.9,
    propaneTankDamage: 125, propaneCatapultDamage: 125,
    softJackhammerDmg: 70, softPickaxeDmg: 0, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'armored_ladder_hatch', name: 'МВК люк со стремянкой', category: 'Двери', maxHp: 1000, hasSoftSide: false,
    c4Damage: 333.34, rocketDamage: 200, satchelDamage: 66.7, expAmmoDamage: 4.0, beancanDamage: 14.5,
    propaneTankDamage: 125, propaneCatapultDamage: 200,
    softJackhammerDmg: 90, softPickaxeDmg: 0, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'high_stone_wall', name: 'Высокая каменная стена', category: 'Ограждения', maxHp: 500, hasSoftSide: false,
    c4Damage: 275, rocketDamage: 125, satchelDamage: 50, expAmmoDamage: 2.89, beancanDamage: 10.87,
    propaneTankDamage: 71.43, propaneCatapultDamage: 125,
    softJackhammerDmg: 0, softPickaxeDmg: 0, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'high_wood_wall', name: 'Высокая деревянная стена', category: 'Ограждения', maxHp: 500, hasSoftSide: false,
    c4Damage: 250, rocketDamage: 166.7, satchelDamage: 83.4, expAmmoDamage: 5.96, beancanDamage: 19.24,
    propaneTankDamage: 125, propaneCatapultDamage: 166.7,
    softJackhammerDmg: 0, softPickaxeDmg: 0, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
];

export const MATERIAL_DECAY_SPEC: Record<BuildingMaterial, { maxHp: number; fullSeconds: number; label: string }> = {
  twig: { maxHp: 10, fullSeconds: 3_600, label: 'Солома' },
  wood: { maxHp: 250, fullSeconds: 10_800, label: 'Дерево' },
  stone: { maxHp: 500, fullSeconds: 18_000, label: 'Камень' },
  metal: { maxHp: 1000, fullSeconds: 28_800, label: 'Металл' },
  hqm: { maxHp: 2000, fullSeconds: 43_200, label: 'МВК' },
};

function getMethodDamage(t: RaidTargetSpec, methodId: ExplosiveMethodSpec['id']): number {
  switch (methodId) {
    case 'c4': return t.c4Damage;
    case 'rocket': return t.rocketDamage;
    case 'satchel': return t.satchelDamage;
    case 'expammo': return t.expAmmoDamage;
    case 'propane': return t.propaneTankDamage;
    case 'beancan': return t.beancanDamage;
  }
}

export interface RaidAnalyzeResult {
  target: RaidTargetSpec;
  hp: number;
  side: 'soft' | 'hard';
  players: number;
  explosiveMethods: Array<{
    id: ExplosiveMethodSpec['id'];
    name: string;
    description: string;
    enabled: boolean;
    count: number | null;
    sulfur: number;
    gunpowder: number;
    lgf: number;
    timeSeconds: number;
  }>;
  bestCombo: {
    items: Array<{ id: ExplosiveMethodSpec['id']; name: string; count: number }>;
    sulfur: number;
    gunpowder: number;
    lgf: number;
    timeSeconds: number;
    savingsVsRockets: number;
  } | null;
  meleeTools: Array<{
    id: string;
    name: string;
    available: boolean;
    toolsCount: number;
    repairs: number;
    hits: number;
    hitsPerPlayer: number;
    timeSeconds: number;
  }>;
}

export function analyzeRaidTarget(params: {
  targetId: string;
  hp?: number | undefined;
  enabledMethods?: ExplosiveMethodSpec['id'][] | undefined;
  side?: 'soft' | 'hard' | undefined;
  players?: number | undefined;
}): RaidAnalyzeResult {
  const target = RAID_TARGETS.find((t) => t.id === params.targetId);
  if (!target) {
    throw new BadRequestException(`Unknown raid target: ${params.targetId}`);
  }

  const hp = Math.max(1, Math.min(target.maxHp, Math.round(params.hp ?? target.maxHp)));
  const side: 'soft' | 'hard' = target.hasSoftSide ? (params.side ?? 'soft') : 'soft';
  const players = Math.max(1, Math.min(16, Math.round(params.players ?? 1)));
  const enabledSet = new Set<ExplosiveMethodSpec['id']>(
    params.enabledMethods?.length ? params.enabledMethods : EXPLOSIVE_METHODS.map((m) => m.id),
  );

  const explosiveMethods = EXPLOSIVE_METHODS.map((rm) => {
    const enabled = enabledSet.has(rm.id);
    const dmg = getMethodDamage(target, rm.id);
    if (!enabled || dmg <= 0) {
      return {
        id: rm.id,
        name: rm.name,
        description: rm.description,
        enabled,
        count: null,
        sulfur: 0,
        gunpowder: 0,
        lgf: 0,
        timeSeconds: 0,
      };
    }

    const count = Math.ceil(hp / dmg);
    const timeSeconds = rm.id === 'expammo' ? Math.max(2, Math.floor(count * 0.15)) : count * rm.timePerUnit;
    return {
      id: rm.id,
      name: rm.name,
      description: rm.description,
      enabled,
      count,
      sulfur: count * rm.sulfurPerUnit,
      gunpowder: count * rm.gunpowderPerUnit,
      lgf: count * rm.lgfPerUnit,
      timeSeconds,
    };
  });

  // Best hybrid combo (ported directly from CalcBestCombo in RustCompanionApp.cs)
  const activeForCombo = EXPLOSIVE_METHODS.filter(
    (rm) => enabledSet.has(rm.id) && getMethodDamage(target, rm.id) > 0,
  );
  let bestCombo: RaidAnalyzeResult['bestCombo'] = null;
  let bestSulfur = Number.POSITIVE_INFINITY;

  for (const rm of activeForCombo) {
    const c = Math.ceil(hp / getMethodDamage(target, rm.id));
    const s = c * rm.sulfurPerUnit;
    if (s < bestSulfur) {
      bestSulfur = s;
      bestCombo = {
        items: [{ id: rm.id, name: rm.name, count: c }],
        sulfur: s,
        gunpowder: c * rm.gunpowderPerUnit,
        lgf: c * rm.lgfPerUnit,
        timeSeconds: rm.id === 'expammo' ? Math.max(2, Math.floor(c * 0.15)) : c * rm.timePerUnit,
        savingsVsRockets: 0,
      };
    }
  }

  for (let a = 0; a < activeForCombo.length; a++) {
    for (let b = 0; b < activeForCombo.length; b++) {
      if (a === b) continue;
      const primary = activeForCombo[a]!;
      const finisher = activeForCombo[b]!;
      const pDmg = getMethodDamage(target, primary.id);
      const fDmg = getMethodDamage(target, finisher.id);
      const maxP = Math.floor(hp / pDmg);
      for (let pCount = 1; pCount <= maxP; pCount++) {
        const rem = hp - pCount * pDmg;
        if (rem <= 0) continue;
        const fCount = Math.ceil(rem / fDmg);
        const totalS = pCount * primary.sulfurPerUnit + fCount * finisher.sulfurPerUnit;
        if (totalS < bestSulfur) {
          bestSulfur = totalS;
          const pTime = primary.id === 'expammo' ? Math.floor(pCount * 0.15) : pCount * primary.timePerUnit;
          const fTime = finisher.id === 'expammo' ? Math.floor(fCount * 0.15) : fCount * finisher.timePerUnit;
          bestCombo = {
            items: [
              { id: primary.id, name: primary.name, count: pCount },
              { id: finisher.id, name: finisher.name, count: fCount },
            ],
            sulfur: totalS,
            gunpowder: pCount * primary.gunpowderPerUnit + fCount * finisher.gunpowderPerUnit,
            lgf: pCount * primary.lgfPerUnit + fCount * finisher.lgfPerUnit,
            timeSeconds: pTime + fTime,
            savingsVsRockets: 0,
          };
        }
      }
    }
  }

  if (bestCombo) {
    const rocketSpec = EXPLOSIVE_METHODS.find((m) => m.id === 'rocket');
    const rocketDmg = getMethodDamage(target, 'rocket');
    if (rocketSpec && rocketDmg > 0) {
      const rocketCost = Math.ceil(hp / rocketDmg) * rocketSpec.sulfurPerUnit;
      bestCombo.savingsVsRockets = Math.max(0, rocketCost - bestCombo.sulfur);
    }
  }

  // Melee / Eco-raid calculation (ported from UpdateMeleeCalc / CalcTool)
  const isSoft = side === 'soft';
  const calcTool = (
    id: string,
    name: string,
    dmg: number,
    applyHardPenalty: boolean,
    secPerHit: number,
    hitsPerTool: number,
    isJack = false,
  ) => {
    const effectiveDmg = applyHardPenalty && !isSoft ? dmg * 0.1 : dmg;
    if (effectiveDmg <= 0) {
      return { id, name, available: false, toolsCount: 0, repairs: 0, hits: 0, hitsPerPlayer: 0, timeSeconds: 0 };
    }
    if (isJack) {
      const repairs = Math.max(0, Math.ceil(hp / effectiveDmg) - 1);
      const timeSeconds = Math.round(((hp / effectiveDmg) * secPerHit) / players);
      return { id, name, available: true, toolsCount: 1, repairs, hits: Math.ceil(hp / effectiveDmg), hitsPerPlayer: Math.ceil(hp / effectiveDmg / players), timeSeconds };
    }
    const hits = Math.ceil(hp / effectiveDmg);
    const toolsCount = hitsPerTool > 0 ? Math.ceil(hits / hitsPerTool) : 1;
    const timeSeconds = Math.round((hits * secPerHit) / players);
    return {
      id,
      name,
      available: true,
      toolsCount,
      repairs: 0,
      hits,
      hitsPerPlayer: Math.ceil(hits / players),
      timeSeconds,
    };
  };

  const meleeTools = [
    calcTool('jackhammer', '⚡ Отбойный молоток', target.softJackhammerDmg, true, 25.0, 0, true),
    calcTool('pickaxe', '⛏️ Кирка', isSoft ? target.softPickaxeDmg : target.hardPickaxeDmg, false, 1.2, 350),
    calcTool('icepick', '🧊 Ледоруб', target.softIcepickDmg, true, 1.0, 300),
    calcTool('hatchet', '🪓 Каменный/металл. топор', isSoft ? target.softHatchetDmg : target.hardHatchetDmg, false, 0.9, 400),
    calcTool('salvaged_axe', '🪓 Пожарный топор', target.softAxeDmg, true, 1.1, 320),
    calcTool('salvaged_sword', '🗡️ Длинный меч', target.softSwordDmg, true, 0.8, 250),
    calcTool('combat_knife', '🔪 Боевой нож', target.softKnifeDmg, true, 0.5, 200),
    calcTool('wooden_spear', '🔱 Деревянное копьё', target.softSpearDmg, true, 1.3, 180),
  ];

  return {
    target,
    hp,
    side,
    players,
    explosiveMethods,
    bestCombo,
    meleeTools,
  };
}

export function calculateRaidPlan(
  items: ReadonlyArray<{ targetId: string; count: number }>,
  method: RaidMethod,
) {
  const mappedMethod: ExplosiveMethodSpec['id'] =
    method === 'rockets'
      ? 'rocket'
      : method === 'explosive_ammo'
        ? 'expammo'
        : method;
  const rm = EXPLOSIVE_METHODS.find((m) => m.id === mappedMethod)!;

  let totalQuantity = 0;
  let sulfur = 0;
  let gunpowder = 0;
  let lowGradeFuel = 0;

  for (const item of items) {
    const target = RAID_TARGETS.find((t) => t.id === item.targetId);
    if (!target) throw new BadRequestException(`Unknown raid target: ${item.targetId}`);
    const count = Math.max(0, Math.floor(item.count));
    if (count === 0) continue;
    const perUnit = Math.ceil(target.maxHp / getMethodDamage(target, mappedMethod));
    const qty = perUnit * count;
    totalQuantity += qty;
    sulfur += qty * rm.sulfurPerUnit;
    gunpowder += qty * rm.gunpowderPerUnit;
    lowGradeFuel += qty * rm.lgfPerUnit;
  }

  return {
    method,
    totalQuantity,
    sulfur,
    gunpowder,
    charcoal: gunpowder * 3,
    metalFragments: 0,
    lowGradeFuel,
  };
}

export function estimateDecayRemainingSeconds(material: BuildingMaterial, currentHp: number): {
  maxHp: number;
  fullSeconds: number;
  remainingSeconds: number;
} {
  const spec = MATERIAL_DECAY_SPEC[material];
  const clamped = Math.max(1, Math.min(spec.maxHp, Math.floor(currentHp)));
  const remainingSeconds = Math.round((clamped / spec.maxHp) * spec.fullSeconds);
  return {
    maxHp: spec.maxHp,
    fullSeconds: spec.fullSeconds,
    remainingSeconds,
  };
}

@Injectable()
export class ToolsService implements OnModuleInit, OnModuleDestroy {
  private decayCheckTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DB_TOKEN) private readonly db: Database,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  onModuleInit(): void {
    this.decayCheckTimer = setInterval(() => {
      void this.checkDueDecayTimers().catch(() => undefined);
    }, 60_000);
  }

  onModuleDestroy(): void {
    if (this.decayCheckTimer) {
      clearInterval(this.decayCheckTimer);
      this.decayCheckTimer = null;
    }
  }

  private async checkDueDecayTimers(): Promise<void> {
    const due = await this.db
      .select({
        id: decayTimers.id,
        label: decayTimers.label,
        material: decayTimers.material,
        gridCell: decayTimers.gridCell,
        decaysAt: decayTimers.decaysAt,
        notifyBeforeM: decayTimers.notifyBeforeM,
        telegramId: users.telegramId,
      })
      .from(decayTimers)
      .innerJoin(userServers, eq(decayTimers.userServerId, userServers.id))
      .innerJoin(users, eq(userServers.userId, users.id))
      .where(and(eq(decayTimers.isNotified, false), lte(decayTimers.decaysAt, new Date(Date.now() + 120 * 60_000))));

    const nowMs = Date.now();
    for (const row of due) {
      const notifyAtMs = row.decaysAt.getTime() - row.notifyBeforeM * 60_000;
      if (nowMs < notifyAtMs) continue;

      await this.db.update(decayTimers).set({ isNotified: true }).where(eq(decayTimers.id, row.id));
      if (!row.telegramId) continue;

      const minutesLeft = Math.max(0, Math.round((row.decaysAt.getTime() - nowMs) / 60_000));
      await this.redis.publish(
        PubSubChannels.eventsFanout,
        JSON.stringify({
          type: 'DECAY_SOON',
          timerId: row.id,
          telegramId: row.telegramId.toString(),
          label: row.label ?? row.material,
          gridCell: row.gridCell,
          minutesLeft,
          ts: nowMs,
        }),
      );
    }
  }

  private async resolveUserServerIds(userServerId?: string, telegramId?: string): Promise<string[]> {
    if (userServerId && userServerId !== '00000000-0000-0000-0000-000000000001') {
      const srv = await this.db.query.userServers.findFirst({
        where: eq(userServers.id, userServerId),
      });
      if (srv) return [srv.id];
    }

    if (telegramId && /^\d+$/.test(telegramId)) {
      const user = await this.db.query.users.findFirst({
        where: eq(users.telegramId, BigInt(telegramId)),
      });
      if (!user) return [];
      const servers = await this.db
        .select({ id: userServers.id })
        .from(userServers)
        .where(eq(userServers.userId, user.id));
      return servers.map((s) => s.id);
    }

    return [];
  }

  async listDecayTimers(params: { userServerId?: string | undefined; telegramId?: string | undefined }) {
    const serverIds = await this.resolveUserServerIds(params.userServerId, params.telegramId);
    if (serverIds.length === 0) return [];

    return this.db
      .select()
      .from(decayTimers)
      .where(inArray(decayTimers.userServerId, serverIds))
      .orderBy(asc(decayTimers.decaysAt));
  }

  async createDecayTimer(dto: {
    userServerId?: string | undefined;
    telegramId?: string | undefined;
    label?: string | undefined;
    material: BuildingMaterial;
    currentHp: number;
    gridCell?: string | undefined;
    notifyBeforeM?: number | undefined;
  }) {
    const serverIds = await this.resolveUserServerIds(dto.userServerId, dto.telegramId);
    const targetServerId = serverIds[0];
    if (!targetServerId) {
      throw new BadRequestException('Нет привязанного сервера Rust+ для создания таймера гниения');
    }

    const est = estimateDecayRemainingSeconds(dto.material, dto.currentHp);
    const decaysAt = new Date(Date.now() + est.remainingSeconds * 1000);

    const [created] = await this.db
      .insert(decayTimers)
      .values({
        userServerId: targetServerId,
        label: dto.label?.trim() || `${MATERIAL_DECAY_SPEC[dto.material].label} (${dto.currentHp} HP)`,
        material: dto.material,
        currentHp: Math.max(1, Math.min(est.maxHp, Math.floor(dto.currentHp))),
        gridCell: dto.gridCell?.trim() || null,
        decaysAt,
        notifyBeforeM: dto.notifyBeforeM ?? 15,
      })
      .returning();

    return created;
  }

  async deleteDecayTimer(id: string) {
    const [deleted] = await this.db
      .delete(decayTimers)
      .where(eq(decayTimers.id, id))
      .returning();
    if (!deleted) {
      throw new NotFoundException(`Decay timer ${id} not found`);
    }
    return { ok: true, id };
  }
}
