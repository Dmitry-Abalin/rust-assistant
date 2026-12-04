export type RaidMethod = 'rockets' | 'c4' | 'satchel' | 'explosive_ammo';
export type BuildingMaterial = 'twig' | 'wood' | 'stone' | 'metal' | 'hqm';

export interface RaidTargetSpec {
  id: string;
  name: string;
  icon: string;
  category: 'Стены' | 'Двери' | 'Ограждения';
  maxHp: number;
  hasSoftSide: boolean;
  c4Damage: number;
  rocketDamage: number;
  satchelDamage: number;
  expAmmoDamage: number;
  beancanDamage: number;
  propaneTankDamage: number;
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
  icon: string;
  description: string;
  sulfurPerUnit: number;
  gunpowderPerUnit: number;
  lgfPerUnit: number;
  timePerUnit: number;
}

export const EXPLOSIVE_METHODS: readonly ExplosiveMethodSpec[] = [
  { id: 'c4', name: 'C4 (Таймерная взрывчатка)', icon: 'explosive.timed.png', description: '2 200 серы · 1 000 пороха · 60 ТНК · 20 сек', sulfurPerUnit: 2200, gunpowderPerUnit: 1000, lgfPerUnit: 60, timePerUnit: 20 },
  { id: 'rocket', name: 'Обычная ракета', icon: 'ammo.rocket.basic.png', description: '1 400 серы · 650 пороха · 30 ТНК · 15 сек', sulfurPerUnit: 1400, gunpowderPerUnit: 650, lgfPerUnit: 30, timePerUnit: 15 },
  { id: 'satchel', name: 'Сумка с зарядами (Сатчель)', icon: 'explosive.satchel.png', description: '480 серы · 240 пороха · 10 сек', sulfurPerUnit: 480, gunpowderPerUnit: 240, lgfPerUnit: 0, timePerUnit: 10 },
  { id: 'expammo', name: 'Разрывные патроны 5.56', icon: 'ammo.rifle.explosive.png', description: '25 серы · 10 пороха за 1 шт · SAR/AK', sulfurPerUnit: 25, gunpowderPerUnit: 10, lgfPerUnit: 0, timePerUnit: 0 },
  { id: 'propane', name: 'Пропановая бомба (Размещённая)', icon: 'propanetank.png', description: '900 серы · 450 пороха · 20 ТНК · 15 сек', sulfurPerUnit: 900, gunpowderPerUnit: 450, lgfPerUnit: 20, timePerUnit: 15 },
  { id: 'beancan', name: 'Бобовая граната', icon: 'grenade.beancan.png', description: '120 серы · 60 пороха · Непредсказуемый', sulfurPerUnit: 120, gunpowderPerUnit: 60, lgfPerUnit: 0, timePerUnit: 7 },
];

export const RAID_TARGETS: readonly RaidTargetSpec[] = [
  {
    id: 'wood_wall', name: 'Деревянная стена', icon: 'wood-wall.png', category: 'Стены', maxHp: 250, hasSoftSide: true,
    c4Damage: 250, rocketDamage: 125, satchelDamage: 83.4, expAmmoDamage: 5.32, beancanDamage: 19.24, propaneTankDamage: 125,
    softJackhammerDmg: 25, softPickaxeDmg: 1.0, softIcepickDmg: 0, softHatchetDmg: 1.25, softAxeDmg: 1.6,
    softSwordDmg: 1.5, softKnifeDmg: 0.4, softSpearDmg: 0.85, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'stone_wall', name: 'Каменная стена', icon: 'stone-wall.png', category: 'Стены', maxHp: 500, hasSoftSide: true,
    c4Damage: 275, rocketDamage: 125, satchelDamage: 50, expAmmoDamage: 2.703, beancanDamage: 10.87, propaneTankDamage: 71.43,
    softJackhammerDmg: 500, softPickaxeDmg: 1.2, softIcepickDmg: 1.6, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0.35, hardPickaxeDmg: 0.14, hardHatchetDmg: 0,
  },
  {
    id: 'metal_wall', name: 'Металлическая стена', icon: 'metal-wall.png', category: 'Стены', maxHp: 1000, hasSoftSide: true,
    c4Damage: 275, rocketDamage: 125, satchelDamage: 43.5, expAmmoDamage: 2.5, beancanDamage: 8.93, propaneTankDamage: 76.93,
    softJackhammerDmg: 120, softPickaxeDmg: 0.35, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'hqm_wall', name: 'МВК стена (Бронированная)', icon: 'armored-wall.png', category: 'Стены', maxHp: 2000, hasSoftSide: true,
    c4Damage: 275, rocketDamage: 133.34, satchelDamage: 43.5, expAmmoDamage: 2.504, beancanDamage: 8.97, propaneTankDamage: 80.0,
    softJackhammerDmg: 60, softPickaxeDmg: 0.15, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'wood_door', name: 'Деревянная дверь', icon: 'door.hinged.wood.png', category: 'Двери', maxHp: 200, hasSoftSide: false,
    c4Damage: 200, rocketDamage: 200, satchelDamage: 100, expAmmoDamage: 12.5, beancanDamage: 33.34, propaneTankDamage: 200,
    softJackhammerDmg: 0, softPickaxeDmg: 2.0, softIcepickDmg: 0, softHatchetDmg: 2.5, softAxeDmg: 3.0,
    softSwordDmg: 2.7, softKnifeDmg: 0, softSpearDmg: 1.2, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'metal_door', name: 'Железная дверь', icon: 'door.hinged.metal.png', category: 'Двери', maxHp: 250, hasSoftSide: false,
    c4Damage: 250, rocketDamage: 125, satchelDamage: 62.5, expAmmoDamage: 4.0, beancanDamage: 13.9, propaneTankDamage: 125,
    softJackhammerDmg: 70, softPickaxeDmg: 0.4, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'garage_door', name: 'Гаражная дверь', icon: 'wall.frame.garagedoor.png', category: 'Двери', maxHp: 600, hasSoftSide: false,
    c4Damage: 300, rocketDamage: 200, satchelDamage: 66.7, expAmmoDamage: 4.0, beancanDamage: 14.3, propaneTankDamage: 120,
    softJackhammerDmg: 85, softPickaxeDmg: 0.45, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'armored_door', name: 'Бронированная дверь (МВК)', icon: 'door.hinged.toptier.png', category: 'Двери', maxHp: 1000, hasSoftSide: false,
    c4Damage: 333.34, rocketDamage: 200, satchelDamage: 66.7, expAmmoDamage: 4.0, beancanDamage: 14.5, propaneTankDamage: 125,
    softJackhammerDmg: 90, softPickaxeDmg: 0, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'ladder_hatch', name: 'Люк со стремянкой', icon: 'floor.ladder.hatch.png', category: 'Двери', maxHp: 250, hasSoftSide: false,
    c4Damage: 250, rocketDamage: 125, satchelDamage: 62.5, expAmmoDamage: 4.0, beancanDamage: 13.9, propaneTankDamage: 125,
    softJackhammerDmg: 70, softPickaxeDmg: 0, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'armored_ladder_hatch', name: 'МВК люк со стремянкой', icon: 'floor-ladder-hatch-toptier.png', category: 'Двери', maxHp: 1000, hasSoftSide: false,
    c4Damage: 333.34, rocketDamage: 200, satchelDamage: 66.7, expAmmoDamage: 4.0, beancanDamage: 14.5, propaneTankDamage: 125,
    softJackhammerDmg: 90, softPickaxeDmg: 0, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'high_stone_wall', name: 'Высокая каменная стена', icon: 'wall.external.high.stone.png', category: 'Ограждения', maxHp: 500, hasSoftSide: false,
    c4Damage: 275, rocketDamage: 125, satchelDamage: 50, expAmmoDamage: 2.89, beancanDamage: 10.87, propaneTankDamage: 71.43,
    softJackhammerDmg: 0, softPickaxeDmg: 0, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
  {
    id: 'high_wood_wall', name: 'Высокая деревянная стена', icon: 'wall.external.high.png', category: 'Ограждения', maxHp: 500, hasSoftSide: false,
    c4Damage: 250, rocketDamage: 166.7, satchelDamage: 83.4, expAmmoDamage: 5.96, beancanDamage: 19.24, propaneTankDamage: 125,
    softJackhammerDmg: 0, softPickaxeDmg: 0, softIcepickDmg: 0, softHatchetDmg: 0, softAxeDmg: 0,
    softSwordDmg: 0, softKnifeDmg: 0, softSpearDmg: 0, hardPickaxeDmg: 0, hardHatchetDmg: 0,
  },
];

export function getRaidMethodDamage(t: RaidTargetSpec, methodId: ExplosiveMethodSpec['id']): number {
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
    icon: string;
    description: string;
    enabled: boolean;
    count: number | null;
    sulfur: number;
    gunpowder: number;
    lgf: number;
    timeSeconds: number;
  }>;
  bestCombo: {
    items: Array<{ id: ExplosiveMethodSpec['id']; name: string; icon: string; count: number }>;
    sulfur: number;
    gunpowder: number;
    lgf: number;
    timeSeconds: number;
    savingsVsRockets: number;
  } | null;
  meleeTools: Array<{
    id: string;
    name: string;
    icon: string;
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
  const target = RAID_TARGETS.find((t) => t.id === params.targetId) ?? RAID_TARGETS[1]!;
  const hp = Math.max(1, Math.min(target.maxHp, Math.round(params.hp ?? target.maxHp)));
  const side: 'soft' | 'hard' = target.hasSoftSide ? (params.side ?? 'soft') : 'soft';
  const players = Math.max(1, Math.min(16, Math.round(params.players ?? 1)));
  const enabledSet = new Set<ExplosiveMethodSpec['id']>(
    params.enabledMethods?.length ? params.enabledMethods : EXPLOSIVE_METHODS.map((m) => m.id),
  );

  const explosiveMethods = EXPLOSIVE_METHODS.map((rm) => {
    const enabled = enabledSet.has(rm.id);
    const dmg = getRaidMethodDamage(target, rm.id);
    if (!enabled || dmg <= 0) {
      return {
        id: rm.id,
        name: rm.name,
        icon: rm.icon,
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
      icon: rm.icon,
      description: rm.description,
      enabled,
      count,
      sulfur: count * rm.sulfurPerUnit,
      gunpowder: count * rm.gunpowderPerUnit,
      lgf: count * rm.lgfPerUnit,
      timeSeconds,
    };
  });

  const activeForCombo = EXPLOSIVE_METHODS.filter(
    (rm) => enabledSet.has(rm.id) && getRaidMethodDamage(target, rm.id) > 0,
  );
  let bestCombo: RaidAnalyzeResult['bestCombo'] = null;
  let bestSulfur = Number.POSITIVE_INFINITY;

  for (const rm of activeForCombo) {
    const c = Math.ceil(hp / getRaidMethodDamage(target, rm.id));
    const s = c * rm.sulfurPerUnit;
    if (s < bestSulfur) {
      bestSulfur = s;
      bestCombo = {
        items: [{ id: rm.id, name: rm.name, icon: rm.icon, count: c }],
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
      const pDmg = getRaidMethodDamage(target, primary.id);
      const fDmg = getRaidMethodDamage(target, finisher.id);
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
              { id: primary.id, name: primary.name, icon: primary.icon, count: pCount },
              { id: finisher.id, name: finisher.name, icon: finisher.icon, count: fCount },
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
    const rocketDmg = getRaidMethodDamage(target, 'rocket');
    if (rocketSpec && rocketDmg > 0) {
      const rocketCost = Math.ceil(hp / rocketDmg) * rocketSpec.sulfurPerUnit;
      bestCombo.savingsVsRockets = Math.max(0, rocketCost - bestCombo.sulfur);
    }
  }

  const isSoft = side === 'soft';
  const calcTool = (
    id: string,
    name: string,
    icon: string,
    dmg: number,
    applyHardPenalty: boolean,
    secPerHit: number,
    hitsPerTool: number,
    isJack = false,
  ) => {
    const effectiveDmg = applyHardPenalty && !isSoft ? dmg * 0.1 : dmg;
    if (effectiveDmg <= 0) {
      return { id, name, icon, available: false, toolsCount: 0, repairs: 0, hits: 0, hitsPerPlayer: 0, timeSeconds: 0 };
    }
    if (isJack) {
      const repairs = Math.max(0, Math.ceil(hp / effectiveDmg) - 1);
      const timeSeconds = Math.round(((hp / effectiveDmg) * secPerHit) / players);
      return {
        id,
        name,
        icon,
        available: true,
        toolsCount: 1,
        repairs,
        hits: Math.ceil(hp / effectiveDmg),
        hitsPerPlayer: Math.ceil(hp / effectiveDmg / players),
        timeSeconds,
      };
    }
    const hits = Math.ceil(hp / effectiveDmg);
    const toolsCount = hitsPerTool > 0 ? Math.ceil(hits / hitsPerTool) : 1;
    const timeSeconds = Math.round((hits * secPerHit) / players);
    return {
      id,
      name,
      icon,
      available: true,
      toolsCount,
      repairs: 0,
      hits,
      hitsPerPlayer: Math.ceil(hits / players),
      timeSeconds,
    };
  };

  const meleeTools = [
    calcTool('jackhammer', 'Отбойный молоток', 'jackhammer.png', target.softJackhammerDmg, true, 25.0, 0, true),
    calcTool('pickaxe', 'Кирка', 'pickaxe.png', isSoft ? target.softPickaxeDmg : target.hardPickaxeDmg, false, 1.2, 350),
    calcTool('icepick', 'Ледоруб', 'icepick.salvaged.png', target.softIcepickDmg, true, 1.0, 300),
    calcTool('hatchet', 'Топор', 'hatchet.png', isSoft ? target.softHatchetDmg : target.hardHatchetDmg, false, 0.9, 400),
    calcTool('salvaged_axe', 'Пожарный топор', 'axe.salvaged.png', target.softAxeDmg, true, 1.1, 320),
    calcTool('salvaged_sword', 'Длинный меч', 'longsword.png', target.softSwordDmg, true, 0.8, 250),
    calcTool('combat_knife', 'Костяной/боевой нож', 'knife.bone.png', target.softKnifeDmg, true, 0.5, 200),
    calcTool('wooden_spear', 'Деревянное копьё', 'spear.wooden.png', target.softSpearDmg, true, 1.3, 180),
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
