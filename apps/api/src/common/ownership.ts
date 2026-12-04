import { timingSafeEqual } from 'node:crypto';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  and,
  automationScenarios,
  clanCollaborators,
  clans,
  decayTimers,
  eq,
  serverCollaborators,
  smartDevices,
  userServers,
  type Database,
} from '@rust-saas/db';

/** Constant-time secret check for admin/webhook headers. */
export function assertTimingSafeSecret(actual: string | undefined, expected: string, message = 'Invalid secret'): void {
  if (!expected || !actual) {
    throw new ForbiddenException(message);
  }
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new ForbiddenException(message);
  }
}

export async function assertClanAccess(
  db: Database,
  clanId: string,
  userId: string,
  requireOwner = false,
): Promise<void> {
  const [clan] = await db
    .select({ id: clans.id, ownerUserId: clans.ownerUserId })
    .from(clans)
    .where(eq(clans.id, clanId))
    .limit(1);
  if (!clan) throw new NotFoundException('Clan not found');
  if (clan.ownerUserId === userId) return;
  if (!requireOwner) {
    const [collab] = await db
      .select({ userId: clanCollaborators.userId })
      .from(clanCollaborators)
      .where(and(eq(clanCollaborators.clanId, clanId), eq(clanCollaborators.userId, userId)))
      .limit(1);
    if (collab) return;
  }
  throw new ForbiddenException('No access to this clan');
}

export async function assertUserServerAccess(
  db: Database,
  userServerId: string,
  userId: string,
  requireOwner = false,
): Promise<{ serverId: string }> {
  const [us] = await db
    .select({ id: userServers.id, userId: userServers.userId, serverId: userServers.serverId })
    .from(userServers)
    .where(eq(userServers.id, userServerId))
    .limit(1);
  if (!us) throw new NotFoundException('Server pairing not found');
  if (us.userId === userId) return { serverId: us.serverId };
  if (!requireOwner) {
    const [collab] = await db
      .select({ userId: serverCollaborators.userId })
      .from(serverCollaborators)
      .where(and(eq(serverCollaborators.userServerId, userServerId), eq(serverCollaborators.userId, userId)))
      .limit(1);
    if (collab) return { serverId: us.serverId };
  }
  throw new ForbiddenException('No access to this server');
}

export async function assertServerAccess(db: Database, serverId: string, userId: string): Promise<void> {
  const [owned] = await db
    .select({ id: userServers.id })
    .from(userServers)
    .where(and(eq(userServers.serverId, serverId), eq(userServers.userId, userId)))
    .limit(1);
  if (owned) return;

  const [collab] = await db
    .select({ id: userServers.id })
    .from(serverCollaborators)
    .innerJoin(userServers, eq(userServers.id, serverCollaborators.userServerId))
    .where(and(eq(userServers.serverId, serverId), eq(serverCollaborators.userId, userId)))
    .limit(1);
  if (collab) return;

  throw new ForbiddenException('No access to this server');
}

export async function assertDeviceAccess(db: Database, deviceId: string, userId: string): Promise<void> {
  const [device] = await db
    .select({ userServerId: smartDevices.userServerId })
    .from(smartDevices)
    .where(eq(smartDevices.id, deviceId))
    .limit(1);
  if (!device) throw new NotFoundException('Smart device not found');
  await assertUserServerAccess(db, device.userServerId, userId);
}

export async function assertDecayTimerAccess(db: Database, timerId: string, userId: string): Promise<void> {
  const [timer] = await db
    .select({ userServerId: decayTimers.userServerId })
    .from(decayTimers)
    .where(eq(decayTimers.id, timerId))
    .limit(1);
  if (!timer) throw new NotFoundException('Decay timer not found');
  await assertUserServerAccess(db, timer.userServerId, userId);
}

export async function assertScenarioAccess(db: Database, scenarioId: string, userId: string): Promise<void> {
  const [scenario] = await db
    .select({ userServerId: automationScenarios.userServerId })
    .from(automationScenarios)
    .where(eq(automationScenarios.id, scenarioId))
    .limit(1);
  if (!scenario) throw new NotFoundException('Scenario not found');
  await assertUserServerAccess(db, scenario.userServerId, userId);
}
