import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { env } from '../../config/env.js';
import { AuthService } from './auth.service.js';

function signInitData(paramsObj: Record<string, string>, botToken: string): string {
  const params = new URLSearchParams(paramsObj);
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

describe('AuthService.verifyTelegramInitData', () => {
  const auth = new AuthService(null as never, null as never);

  it('verifies valid HMAC-SHA256 initData', () => {
    const token = env.TELEGRAM_BOT_TOKEN || '123456:TEST_TOKEN';
    if (!env.TELEGRAM_BOT_TOKEN) {
      env.TELEGRAM_BOT_TOKEN = token;
    }
    const initData = signInitData(
      {
        auth_date: String(Math.floor(Date.now() / 1000)),
        user: JSON.stringify({ id: 987654321, username: 'rust_player' }),
      },
      token,
    );

    const result = auth.verifyTelegramInitData(initData);
    expect(result).toEqual({ telegramId: '987654321', username: 'rust_player' });
  });

  it('rejects expired initData', () => {
    const token = env.TELEGRAM_BOT_TOKEN || '123456:TEST_TOKEN';
    if (!env.TELEGRAM_BOT_TOKEN) env.TELEGRAM_BOT_TOKEN = token;
    const initData = signInitData(
      { auth_date: String(Math.floor(Date.now() / 1000) - 90_000), user: JSON.stringify({ id: 123 }) },
      token,
    );
    expect(() => auth.verifyTelegramInitData(initData)).toThrow();
  });

  it('rejects tampered initData', () => {
    const token = env.TELEGRAM_BOT_TOKEN || '123456:TEST_TOKEN';
    const initData = signInitData(
      { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 123 }) },
      token,
    ).replace('123', '456');

    expect(() => auth.verifyTelegramInitData(initData)).toThrow();
  });

  it('signs and verifies web session tokens', () => {
    const token = auth.signWebToken('11111111-1111-1111-1111-111111111111', 3600);
    expect(auth.verifyWebToken(`Bearer ${token}`)).toEqual({
      userId: '11111111-1111-1111-1111-111111111111',
    });
    expect(() => auth.verifyWebToken(`${token}tampered`)).toThrow();
  });

  it('verifies Telegram Login Widget HMAC payload', () => {
    const token = env.TELEGRAM_BOT_TOKEN || '123456:TEST_TOKEN';
    if (!env.TELEGRAM_BOT_TOKEN) env.TELEGRAM_BOT_TOKEN = token;
    const authDate = Math.floor(Date.now() / 1000);
    const fields = { auth_date: String(authDate), first_name: 'Rust', id: '871808957', username: 'rustplayer' };
    const dataCheckString = Object.entries(fields)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');
    const secret = createHash('sha256').update(token).digest();
    const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex');

    const res = auth.verifyTelegramWidgetAuth({ ...fields, hash });
    expect(res).toEqual({ telegramId: '871808957', username: 'rustplayer' });
  });
});
