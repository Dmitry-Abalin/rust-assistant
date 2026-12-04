import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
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
@Controller('osint')
export class OsintController {
  constructor(private readonly osintService: OsintService) {}

  @Get('lookup')
  @ApiQuery({ name: 'q', required: true, example: '76561198000000000' })
  @ApiQuery({ name: 'telegramId', required: false, example: '871808957' })
  async lookup(@Query('q') q = '', @Query('telegramId') telegramId?: string) {
    return this.osintService.lookup(q, telegramId);
  }

  @Post('ai-analyze')
  async aiAnalyze(@Body() dto: AiAnalyzeDto) {
    return this.osintService.analyzeWithAi(dto.query, dto.telegramId);
  }
}
