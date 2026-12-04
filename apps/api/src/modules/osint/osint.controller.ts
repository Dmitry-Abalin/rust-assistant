import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { AuthGuard, CurrentUser, type AuthenticatedUser } from '../../common/auth.guard.js';
import { OsintService } from './osint.service.js';

class AiAnalyzeDto {
  @ApiProperty({ example: '76561198395579648' })
  @IsString()
  query!: string;

  @ApiProperty({ required: false, example: '871808957' })
  @IsOptional()
  @IsString()
  telegramId?: string;
}

@ApiTags('osint')
@UseGuards(AuthGuard)
@Controller('osint')
export class OsintController {
  constructor(private readonly osintService: OsintService) {}

  @Get('lookup')
  @ApiQuery({ name: 'q', required: true, example: '76561198000000000' })
  async lookup(@CurrentUser() user: AuthenticatedUser, @Query('q') q = '') {
    return this.osintService.lookup(q, user.telegramId ?? undefined);
  }

  @Post('ai-analyze')
  async aiAnalyze(@CurrentUser() user: AuthenticatedUser, @Body() dto: AiAnalyzeDto) {
    return this.osintService.analyzeWithAi(dto.query, user.telegramId ?? undefined);
  }
}
