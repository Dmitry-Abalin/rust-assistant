import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  analyzeRaidTarget,
  type BuildingMaterial,
  calculateRaidPlan,
  EXPLOSIVE_METHODS,
  type ExplosiveMethodSpec,
  MATERIAL_DECAY_SPEC,
  RAID_TARGETS,
  type RaidMethod,
  ToolsService,
} from './tools.service.js';

class RaidItemDto {
  @IsString()
  targetId!: string;

  @IsInt()
  @Min(0)
  @Max(500)
  count!: number;
}

class CalculateRaidDto {
  @IsIn(['rockets', 'c4', 'satchel', 'explosive_ammo'])
  method!: RaidMethod;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RaidItemDto)
  items!: RaidItemDto[];
}

class AnalyzeRaidDto {
  @IsString()
  targetId!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2000)
  hp?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  enabledMethods?: ExplosiveMethodSpec['id'][];

  @IsOptional()
  @IsIn(['soft', 'hard'])
  side?: 'soft' | 'hard';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(16)
  players?: number;
}

class CreateDecayTimerDto {
  @IsOptional()
  @IsString()
  userServerId?: string;

  @IsOptional()
  @IsString()
  telegramId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  label?: string;

  @IsIn(['twig', 'wood', 'stone', 'metal', 'hqm'])
  material!: BuildingMaterial;

  @IsInt()
  @Min(1)
  @Max(2000)
  currentHp!: number;

  @IsOptional()
  @IsString()
  @MaxLength(8)
  gridCell?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(120)
  notifyBeforeM?: number;
}

@ApiTags('tools')
@Controller('tools')
export class ToolsController {
  constructor(private readonly toolsService: ToolsService) {}

  @Get('raid/targets')
  @ApiOperation({ summary: 'List raidable Rust targets, explosive methods, and decay materials' })
  getRaidTargets() {
    return {
      targets: RAID_TARGETS,
      methods: EXPLOSIVE_METHODS,
      materials: MATERIAL_DECAY_SPEC,
    };
  }

  @Post('raid/analyze')
  @ApiOperation({ summary: 'Full raid analysis: all 7 explosive methods, optimal hybrid combo, and eco-raid melee tools' })
  analyzeRaid(@Body() dto: AnalyzeRaidDto) {
    return analyzeRaidTarget(dto);
  }

  @Post('raid/calculate')
  @ApiOperation({ summary: 'Calculate total sulfur, gunpowder, charcoal, and LGF for a raid batch' })
  calculateRaid(@Body() dto: CalculateRaidDto) {
    return calculateRaidPlan(dto.items, dto.method);
  }

  @Get('decay')
  @ApiOperation({ summary: 'List decay timers for userServerId or telegramId' })
  listDecay(
    @Query('userServerId') userServerId?: string,
    @Query('telegramId') telegramId?: string,
  ) {
    return this.toolsService.listDecayTimers({ userServerId, telegramId });
  }

  @Post('decay')
  @ApiOperation({ summary: 'Create a structure decay timer' })
  createDecay(@Body() dto: CreateDecayTimerDto) {
    return this.toolsService.createDecayTimer(dto);
  }

  @Delete('decay/:id')
  @ApiOperation({ summary: 'Delete a decay timer' })
  deleteDecay(@Param('id', ParseUUIDPipe) id: string) {
    return this.toolsService.deleteDecayTimer(id);
  }
}
