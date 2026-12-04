import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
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
@Controller('clans')
export class ClansController {
  constructor(private readonly clansService: ClansService) {}

  @Get()
  @ApiOperation({ summary: 'List clans and members for a user (ownerUserId or telegramId)' })
  async list(
    @Query('ownerUserId') ownerUserId?: string,
    @Query('telegramId') telegramId?: string,
  ) {
    return this.clansService.listClans({ ownerUserId, telegramId });
  }

  @Post()
  @ApiOperation({ summary: 'Create a tracked clan' })
  async create(@Body() dto: CreateClanDto) {
    return this.clansService.createClan(dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a tracked clan' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.clansService.deleteClan(id);
  }

  @Post(':id/members')
  @ApiOperation({ summary: 'Resolve Steam player via OSINT and add to clan' })
  async addMember(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddClanMemberDto) {
    return this.clansService.addMember(id, dto.steamQuery, dto.roleNote);
  }

  @Delete(':id/members/:steamId64')
  @ApiOperation({ summary: 'Remove a Steam player from clan' })
  async removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('steamId64') steamId64: string,
  ) {
    return this.clansService.removeMember(id, steamId64);
  }

  @Get(':id/heatmap')
  @ApiOperation({ summary: 'Compute 7x24 UTC activity heatmap for clan members' })
  async heatmap(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('days') daysRaw?: string,
  ) {
    const days = daysRaw ? Number.parseInt(daysRaw, 10) : 14;
    return this.clansService.getHeatmap(id, Number.isFinite(days) ? days : 14);
  }

  @Post(':id/invite')
  @ApiOperation({ summary: 'Invite a teammate (by Telegram ID or @username) to collaborate on this clan' })
  async invite(@Param('id', ParseUUIDPipe) id: string, @Body() dto: InviteCollaboratorDto) {
    return this.clansService.inviteCollaborator(id, dto.target);
  }

  @Delete(':id/collaborators/:userId')
  @ApiOperation({ summary: 'Remove a collaborator from this clan' })
  async removeCollaborator(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.clansService.removeCollaborator(id, userId);
  }
}
