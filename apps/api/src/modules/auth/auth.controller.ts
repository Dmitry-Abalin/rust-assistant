import { Body, Controller, Get, Headers, Post, Query, Req, Res } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, Matches } from 'class-validator';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';

class TelegramAuthDto {
  @ApiProperty()
  @IsString()
  initData!: string;
}

class DesktopPairDto {
  @ApiProperty({ example: '482910' })
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  deviceName?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  appVersion?: string;
}

class TelegramWidgetDto {
  @IsOptional()
  id?: string | number;

  @IsOptional()
  @IsString()
  first_name?: string;

  @IsOptional()
  @IsString()
  last_name?: string;

  @IsOptional()
  @IsString()
  username?: string;

  @IsOptional()
  @IsString()
  photo_url?: string;

  @IsOptional()
  auth_date?: string | number;

  @IsString()
  hash!: string;
}

class TelegramCodeDto {
  @IsString()
  @Matches(/^\d{6}$/)
  code!: string;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('telegram')
  async telegramAuth(@Body() dto: TelegramAuthDto) {
    const { telegramId, username } = this.authService.verifyTelegramInitData(dto.initData);
    const user = await this.authService.upsertTelegramUser(telegramId, username);
    return { user };
  }

  @Post('desktop/pair')
  async desktopPair(@Body() dto: DesktopPairDto) {
    const { telegramId } = await this.authService.consumeDesktopPairCode(dto.code);
    const user = await this.authService.upsertTelegramUser(telegramId, null);
    const sessionToken = await this.authService.createDesktopSession({
      userId: user.id,
      deviceName: dto.deviceName,
      appVersion: dto.appVersion,
    });
    return {
      paired: true,
      sessionToken,
      userId: user.id,
      telegramId: user.telegramId ? user.telegramId.toString() : null,
      username: user.username,
      subscription: {
        tier: user.subscriptionTier,
        expiresAt: user.subscriptionExpiresAt ? user.subscriptionExpiresAt.toISOString() : null,
        isActive:
          user.subscriptionTier !== 'free' &&
          (!user.subscriptionExpiresAt || user.subscriptionExpiresAt.getTime() > Date.now()),
      },
    };
  }

  @Get('desktop/me')
  async desktopMe(@Headers('authorization') authHeader?: string) {
    return this.authService.verifyDesktopSession(authHeader);
  }

  @Post('web/telegram-widget')
  async webTelegramWidget(@Body() dto: TelegramWidgetDto) {
    const { telegramId, username } = this.authService.verifyTelegramWidgetAuth(
      dto as unknown as Record<string, string | number | undefined>,
    );
    const user = await this.authService.upsertTelegramUser(telegramId, username);
    const webToken = this.authService.signWebToken(user.id);
    return {
      webToken,
      profile: await this.authService.getWebProfile(`Bearer ${webToken}`),
    };
  }

  @Post('web/telegram-code')
  async webTelegramCode(@Body() dto: TelegramCodeDto) {
    const { telegramId } = await this.authService.consumeDesktopPairCode(dto.code);
    const user = await this.authService.upsertTelegramUser(telegramId, null);
    const webToken = this.authService.signWebToken(user.id);
    return {
      webToken,
      profile: await this.authService.getWebProfile(`Bearer ${webToken}`),
    };
  }

  @Get('web/me')
  async webMe(@Headers('authorization') authHeader?: string) {
    return this.authService.getWebProfile(authHeader);
  }

  @Post('web/link-telegram')
  async webLinkTelegram(
    @Headers('authorization') authHeader: string | undefined,
    @Body() dto: Partial<TelegramWidgetDto> & { code?: string },
  ) {
    const { userId } = this.authService.verifyWebToken(authHeader);
    let telegramId: string;
    let username: string | null = null;

    if (dto.code && /^\d{6}$/.test(dto.code)) {
      const consumed = await this.authService.consumeDesktopPairCode(dto.code);
      telegramId = consumed.telegramId;
    } else {
      const verified = this.authService.verifyTelegramWidgetAuth(
        dto as unknown as Record<string, string | number | undefined>,
      );
      telegramId = verified.telegramId;
      username = verified.username;
    }

    const res = await this.authService.linkTelegramToUser(userId, telegramId, username);
    return {
      webToken: res.webToken,
      profile: await this.authService.getWebProfile(`Bearer ${res.webToken}`),
    };
  }

  @Get('steam/login')
  steamLogin(
    @Query('redirectOrigin') redirectOrigin: string | undefined,
    @Query('token') token: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    let linkUserId: string | undefined;
    if (token) {
      linkUserId = this.authService.verifyWebToken(token).userId;
    }
    const proto = (req.headers['x-forwarded-proto'] as string | undefined) ?? req.protocol;
    const host = (req.headers['x-forwarded-host'] as string | undefined) ?? req.get('host') ?? '127.0.0.1:3000';
    const url = this.authService.buildSteamLoginUrl({
      callbackBaseUrl: `${proto}://${host}`,
      ...(redirectOrigin ? { redirectOrigin } : {}),
      ...(linkUserId ? { linkUserId } : {}),
    });
    res.redirect(url);
  }

  @Get('steam/link')
  steamLink(@Query('telegramId') telegramId: string, @Req() req: Request, @Res() res: Response) {
    const proto = (req.headers['x-forwarded-proto'] as string | undefined) ?? req.protocol;
    const host = (req.headers['x-forwarded-host'] as string | undefined) ?? req.get('host') ?? '127.0.0.1:3000';
    const url = this.authService.buildSteamOpenIdUrl(telegramId, `${proto}://${host}`);
    res.redirect(url);
  }

  @Get('steam/callback')
  async steamCallback(@Query() query: Record<string, string>, @Res() res: Response) {
    const result = await this.authService.verifySteamOpenIdCallback(query);
    if (result.redirectUrl) {
      res.redirect(result.redirectUrl);
      return;
    }
    res.json(result);
  }
}
