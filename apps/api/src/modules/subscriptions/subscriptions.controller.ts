import { Body, Controller, Get, Headers, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { AuthGuard, CurrentUser, type AuthenticatedUser } from '../../common/auth.guard.js';
import { assertTimingSafeSecret } from '../../common/ownership.js';
import { env } from '../../config/env.js';
import { AuthService } from '../auth/auth.service.js';
import { SubscriptionsService } from './subscriptions.service.js';

class ActivateKeyDto {
  @IsOptional()
  @IsString()
  telegramId?: string;

  @IsString()
  code!: string;
}

class ActivateWebKeyDto {
  @IsString()
  code!: string;
}

class CheckoutDto {
  @IsIn(['pro', 'clan'])
  tier!: 'pro' | 'clan';

  @IsInt()
  @Min(1)
  @Max(365)
  durationDays!: number;

  @IsIn(['rub', 'usd'])
  currency!: 'rub' | 'usd';
}

class PaymentWebhookDto {
  @IsString()
  userId!: string;

  @IsInt()
  @Min(1)
  @Max(3650)
  durationDays!: number;

  @IsOptional()
  @IsString()
  tier?: string;
}

class GenerateKeysDto {
  @IsInt()
  @Min(1)
  @Max(3650)
  durationDays!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  count?: number;

  @IsOptional()
  @IsString()
  tier?: string;
}

class ExtendSubscriptionDto {
  @IsString()
  target!: string;

  @IsInt()
  @Min(1)
  @Max(3650)
  durationDays!: number;

  @IsOptional()
  @IsString()
  tier?: string;
}

@ApiTags('subscriptions')
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(
    private readonly subsService: SubscriptionsService,
    private readonly authService: AuthService,
  ) {}

  @Get('plans')
  @ApiOperation({ summary: 'Get subscription tiers, dual currency pricing and payment options' })
  getPlans() {
    return this.subsService.getPlans();
  }

  @Get('status')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Get subscription status for authenticated user' })
  getStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.subsService.getStatus(user.telegramId ?? undefined);
  }

  @Post('activate')
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Activate an encrypted/signed FunPay license key' })
  activate(@CurrentUser() user: AuthenticatedUser, @Body() dto: ActivateKeyDto) {
    return this.subsService.activateKeyForUser(user.userId, dto.code);
  }

  @Post('activate-web')
  @ApiOperation({ summary: 'Activate license key for an authenticated web user (Telegram or Steam)' })
  activateWeb(@Headers('authorization') authHeader: string | undefined, @Body() dto: ActivateWebKeyDto) {
    const { userId } = this.authService.verifyWebToken(authHeader);
    return this.subsService.activateKeyForUser(userId, dto.code);
  }

  @Post('checkout')
  @ApiOperation({ summary: 'Initiate FunPay or direct acquiring checkout for authenticated web user' })
  checkout(@Headers('authorization') authHeader: string | undefined, @Body() dto: CheckoutDto) {
    const { userId } = this.authService.verifyWebToken(authHeader);
    if (env.PAYMENT_PROVIDER_URL) {
      const separator = env.PAYMENT_PROVIDER_URL.includes('?') ? '&' : '?';
      const checkoutUrl = `${env.PAYMENT_PROVIDER_URL}${separator}userId=${encodeURIComponent(userId)}&tier=${dto.tier}&days=${dto.durationDays}&currency=${dto.currency}`;
      return { mode: 'direct', checkoutUrl, userId };
    }
    return {
      mode: 'funpay',
      checkoutUrl: env.FUNPAY_SHOP_URL,
      userId,
      tier: dto.tier,
      durationDays: dto.durationDays,
    };
  }

  @Post('webhook')
  @ApiOperation({ summary: 'Payment gateway webhook to extend subscription by userId' })
  paymentWebhook(@Headers('x-admin-secret') secret: string | undefined, @Body() dto: PaymentWebhookDto) {
    assertTimingSafeSecret(secret, env.ADMIN_API_SECRET || env.ENCRYPTION_MASTER_KEY, 'Invalid webhook secret');
    return this.subsService.extendByUserId(dto.userId, dto.durationDays, dto.tier ?? 'pro');
  }

  @Post('keys')
  @ApiOperation({ summary: 'Generate batch of one-time signed keys for FunPay (admin secret required)' })
  generateKeys(
    @Headers('x-admin-secret') secret: string | undefined,
    @Body() dto: GenerateKeysDto,
  ) {
    assertTimingSafeSecret(secret, env.ADMIN_API_SECRET || env.ENCRYPTION_MASTER_KEY, 'Invalid admin secret');
    return this.subsService.generateKeys({
      durationDays: dto.durationDays,
      count: dto.count ?? 1,
      tier: dto.tier,
    });
  }

  @Post('extend')
  @ApiOperation({ summary: 'Extend subscription directly for a user by Telegram ID or @username (admin secret required)' })
  extend(
    @Headers('x-admin-secret') secret: string | undefined,
    @Body() dto: ExtendSubscriptionDto,
  ) {
    assertTimingSafeSecret(secret, env.ADMIN_API_SECRET || env.ENCRYPTION_MASTER_KEY, 'Invalid admin secret');
    return this.subsService.extendForUser(dto.target, dto.durationDays, dto.tier ?? 'pro');
  }
}
