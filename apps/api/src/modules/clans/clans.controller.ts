import { Body, Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Database } from '@rust-saas/db';
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { AuthGuard, CurrentUser, type AuthenticatedUser } from '../../common/auth.guard.js';
import { assertClanAccess } from '../../common/ownership.js';
import { DB_TOKEN } from '../../infra/infra.module.js';
import { ClansService } from './clans.service.js';

class CreateClanDto {
  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @IsOptional()
  @IsString()
  telegramId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  tag?: string;

  @IsOptional()
  @IsString()
  @MaxLength(7)
  tagColor?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

class AddClanMemberDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  steamQuery!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  roleNote?: string;
}

class InviteCollaboratorDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  target!: string;
}

@ApiTags('clans')
@UseGuards(AuthGuard)
@Controller('clans')
export class ClansController {
  constructor(
    private readonly clansService: ClansService,
    @Inject(DB_TOKEN) private readonly db: Database,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List clans and members for authenticated user' })
  async list(@CurrentUser() user: AuthenticatedUser) {
    return this.clansService.listClans({ ownerUserId: user.userId });
  }

  @Post()
  @ApiOperation({ summary: 'Create a tracked clan' })
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateClanDto) {
    return this.clansService.createClan({
      ...dto,
      ownerUserId: user.userId,
      telegramId: user.telegramId ?? undefined,
    });
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a tracked clan' })
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    await assertClanAccess(this.db, id, user.userId, true);
    return this.clansService.deleteClan(id);
  }

  @Post(':id/members')
  @ApiOperation({ summary: 'Resolve Steam player via OSINT and add to clan' })
  async addMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddClanMemberDto,
  ) {
    await assertClanAccess(this.db, id, user.userId);
    return this.clansService.addMember(id, dto.steamQuery, dto.roleNote);
  }

  @Delete(':id/members/:steamId64')
  @ApiOperation({ summary: 'Remove a Steam player from clan' })
  async removeMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('steamId64') steamId64: string,
  ) {
    await assertClanAccess(this.db, id, user.userId);
    return this.clansService.removeMember(id, steamId64);
  }

  @Get(':id/heatmap')
  @ApiOperation({ summary: 'Compute 7x24 UTC activity heatmap for clan members' })
  async heatmap(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('days') daysRaw?: string,
  ) {
    await assertClanAccess(this.db, id, user.userId);
    const days = daysRaw ? Number.parseInt(daysRaw, 10) : 14;
    return this.clansService.getHeatmap(id, Number.isFinite(days) ? days : 14);
  }

  @Post(':id/invite')
  @ApiOperation({ summary: 'Invite a teammate (by Telegram ID or @username) to collaborate on this clan' })
  async invite(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InviteCollaboratorDto,
  ) {
    await assertClanAccess(this.db, id, user.userId, true);
    return this.clansService.inviteCollaborator(id, dto.target);
  }

  @Delete(':id/collaborators/:userId')
  @ApiOperation({ summary: 'Remove a collaborator from this clan' })
  async removeCollaborator(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await assertClanAccess(this.db, id, user.userId, true);
    return this.clansService.removeCollaborator(id, userId);
  }
}
