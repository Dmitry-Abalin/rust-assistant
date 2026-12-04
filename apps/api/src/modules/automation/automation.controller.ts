import { Body, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { eq, vendingAlerts, type Database } from '@rust-saas/db';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { AuthGuard, CurrentUser, type AuthenticatedUser } from '../../common/auth.guard.js';
import { assertScenarioAccess, assertUserServerAccess } from '../../common/ownership.js';
import { DB_TOKEN } from '../../infra/infra.module.js';
import { AutomationService } from './automation.service.js';

class CreateScenarioDto {
  @ApiProperty({ example: 'Анти-рейд свет' })
  @IsString()
  name!: string;

  @ApiProperty({ enum: ['smart_alarm', 'storage_low', 'teammate_death'] })
  @IsIn(['smart_alarm', 'storage_low', 'teammate_death'])
  triggerType!: 'smart_alarm' | 'storage_low' | 'teammate_death';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  triggerDeviceId?: string;

  @ApiProperty({ enum: ['device_toggle', 'group_toggle'] })
  @IsIn(['device_toggle', 'group_toggle'])
  actionType!: 'device_toggle' | 'group_toggle';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  targetDeviceId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  targetGroupName?: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  targetValue!: boolean;

  @ApiProperty({ required: false, default: 60 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(86400)
  cooldownSec?: number;
}

class UpdateScenarioDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  targetValue?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(86400)
  cooldownSec?: number;
}

class CreateVendingAlertDto {
  @ApiProperty({ required: false, example: '871808957' })
  @IsOptional()
  @IsString()
  telegramId?: string;

  @ApiProperty({ example: '00000000-0000-0000-0000-000000000000' })
  @IsString()
  serverId!: string;

  @ApiProperty({ required: false, example: 1545779598 })
  @IsOptional()
  @IsInt()
  itemId?: number;

  @ApiProperty({ required: false, example: 'AK-47 / Rifle' })
  @IsOptional()
  @IsString()
  itemName?: string;

  @ApiProperty({ required: false, example: 500 })
  @IsOptional()
  @IsInt()
  @Min(0)
  maxPrice?: number;

  @ApiProperty({ required: false, example: -932201673 })
  @IsOptional()
  @IsInt()
  currencyItemId?: number;

  @ApiProperty({ required: false, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  minStock?: number;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  notifyTg?: boolean;
}

class UpdateVendingAlertDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @Min(0)
  maxPrice?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsInt()
  @Min(1)
  minStock?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  itemName?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  notifyTg?: boolean;
}

@ApiTags('automation')
@UseGuards(AuthGuard)
@Controller()
export class AutomationController {
  constructor(
    private readonly automationService: AutomationService,
    @Inject(DB_TOKEN) private readonly db: Database,
  ) {}

  private async assertVendingAlertOwner(id: string, userId: string): Promise<void> {
    const [alert] = await this.db
      .select({ userId: vendingAlerts.userId })
      .from(vendingAlerts)
      .where(eq(vendingAlerts.id, id))
      .limit(1);
    if (!alert) throw new NotFoundException('Vending alert not found');
    if (alert.userId !== userId) throw new ForbiddenException('No access to this vending alert');
  }

  @Get('servers/:userServerId/storage')
  async getStorageStatus(@CurrentUser() user: AuthenticatedUser, @Param('userServerId') userServerId: string) {
    await assertUserServerAccess(this.db, userServerId, user.userId);
    return this.automationService.getStorageStatus(userServerId);
  }

  @Get('servers/:userServerId/scenarios')
  async listScenarios(@CurrentUser() user: AuthenticatedUser, @Param('userServerId') userServerId: string) {
    await assertUserServerAccess(this.db, userServerId, user.userId);
    return this.automationService.listScenarios(userServerId);
  }

  @Post('servers/:userServerId/scenarios')
  async createScenario(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userServerId') userServerId: string,
    @Body() dto: CreateScenarioDto,
  ) {
    await assertUserServerAccess(this.db, userServerId, user.userId);
    return this.automationService.createScenario(userServerId, dto);
  }

  @Put('scenarios/:id')
  async updateScenario(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateScenarioDto,
  ) {
    await assertScenarioAccess(this.db, id, user.userId);
    return this.automationService.updateScenario(id, dto);
  }

  @Delete('scenarios/:id')
  async deleteScenario(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    await assertScenarioAccess(this.db, id, user.userId);
    return this.automationService.deleteScenario(id);
  }

  @Get('vending-alerts')
  listVendingAlerts(@CurrentUser() user: AuthenticatedUser) {
    return this.automationService.listVendingAlerts(user.telegramId ?? '');
  }

  @Post('vending-alerts')
  createVendingAlert(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateVendingAlertDto) {
    return this.automationService.createVendingAlert({
      ...dto,
      telegramId: user.telegramId ?? '',
    });
  }

  @Put('vending-alerts/:id')
  async updateVendingAlert(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateVendingAlertDto,
  ) {
    await this.assertVendingAlertOwner(id, user.userId);
    return this.automationService.updateVendingAlert(id, dto);
  }

  @Delete('vending-alerts/:id')
  async deleteVendingAlert(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    await this.assertVendingAlertOwner(id, user.userId);
    return this.automationService.deleteVendingAlert(id);
  }
}
