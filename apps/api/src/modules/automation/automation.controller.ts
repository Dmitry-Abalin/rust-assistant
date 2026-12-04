import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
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
  @ApiProperty({ example: '871808957' })
  @IsString()
  telegramId!: string;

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
@Controller()
export class AutomationController {
  constructor(private readonly automationService: AutomationService) {}

  @Get('servers/:userServerId/storage')
  getStorageStatus(@Param('userServerId') userServerId: string) {
    return this.automationService.getStorageStatus(userServerId);
  }

  @Get('servers/:userServerId/scenarios')
  listScenarios(@Param('userServerId') userServerId: string) {
    return this.automationService.listScenarios(userServerId);
  }

  @Post('servers/:userServerId/scenarios')
  createScenario(@Param('userServerId') userServerId: string, @Body() dto: CreateScenarioDto) {
    return this.automationService.createScenario(userServerId, dto);
  }

  @Put('scenarios/:id')
  updateScenario(@Param('id') id: string, @Body() dto: UpdateScenarioDto) {
    return this.automationService.updateScenario(id, dto);
  }

  @Delete('scenarios/:id')
  deleteScenario(@Param('id') id: string) {
    return this.automationService.deleteScenario(id);
  }

  @Get('vending-alerts')
  listVendingAlerts(@Query('telegramId') telegramId: string) {
    return this.automationService.listVendingAlerts(telegramId);
  }

  @Post('vending-alerts')
  createVendingAlert(@Body() dto: CreateVendingAlertDto) {
    return this.automationService.createVendingAlert(dto);
  }

  @Put('vending-alerts/:id')
  updateVendingAlert(@Param('id') id: string, @Body() dto: UpdateVendingAlertDto) {
    return this.automationService.updateVendingAlert(id, dto);
  }

  @Delete('vending-alerts/:id')
  deleteVendingAlert(@Param('id') id: string) {
    return this.automationService.deleteVendingAlert(id);
  }
}
