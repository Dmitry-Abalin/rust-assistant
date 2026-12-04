import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { eq, users, type Database } from '@rust-saas/db';
import { env } from '../config/env.js';
import { DB_TOKEN } from '../infra/infra.module.js';
import { AuthService } from '../modules/auth/auth.service.js';

export interface AuthenticatedUser {
  userId: string;
  telegramId: string | null;
}

interface AuthedRequest {
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  user?: AuthenticatedUser;
}

function readHeader(headers: AuthedRequest['headers'], name: string): string | undefined {
  const val = headers[name.toLowerCase()];
  return Array.isArray(val) ? val[0] : val;
}

/**
 * Verifies either a web Bearer JWT or Telegram Mini App `x-telegram-init-data` header
 * and attaches `req.user` (`userId`, `telegramId`).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    @Inject(DB_TOKEN) private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const authHeader = readHeader(req.headers, 'authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const { userId } = this.authService.verifyWebToken(authHeader);
      const [user] = await this.db
        .select({ id: users.id, telegramId: users.telegramId })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!user) {
        throw new UnauthorizedException({ code: 'USER_NOT_FOUND', message: 'User does not exist' });
      }
      req.user = {
        userId: user.id,
        telegramId: user.telegramId ? user.telegramId.toString() : null,
      };
      return true;
    }

    const initData = readHeader(req.headers, 'x-telegram-init-data');
    if (initData) {
      const { telegramId, username } = this.authService.verifyTelegramInitData(initData);
      const user = await this.authService.upsertTelegramUser(telegramId, username);
      req.user = { userId: user.id, telegramId };
      return true;
    }

    if (env.NODE_ENV === 'development' && env.DEV_BYPASS_TG_AUTH) {
      const rawTg =
        readHeader(req.headers, 'x-dev-telegram-id') ??
        (typeof req.query?.['telegramId'] === 'string' ? req.query['telegramId'] : undefined) ??
        (typeof req.body?.['telegramId'] === 'string' ? req.body['telegramId'] : undefined);
      if (rawTg && /^\d+$/.test(rawTg)) {
        const user = await this.authService.upsertTelegramUser(rawTg, null);
        req.user = { userId: user.id, telegramId: rawTg };
        return true;
      }
    }

    throw new UnauthorizedException({
      code: 'AUTH_REQUIRED',
      message: 'Valid Bearer token or x-telegram-init-data header is required',
    });
  }
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.user) {
      throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Authentication required' });
    }
    return req.user;
  },
);
