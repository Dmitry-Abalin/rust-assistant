import 'reflect-metadata';
import { CallHandler, ExecutionContext, Injectable, NestInterceptor, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import pino from 'pino';
import { map, type Observable } from 'rxjs';
import { AppModule } from './app.module.js';
import { GlobalHttpExceptionFilter } from './common/http-exception.filter.js';
import { env } from './config/env.js';
import { SyncGatewayService } from './modules/sync/sync-gateway.service.js';

function serializeBigInts(val: unknown): unknown {
  if (typeof val === 'bigint') return val.toString();
  if (Array.isArray(val)) return val.map(serializeBigInts);
  if (val !== null && typeof val === 'object' && !(val instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = serializeBigInts(v);
    }
    return out;
  }
  return val;
}

@Injectable()
class BigIntSerializerInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map(serializeBigInts));
  }
}

const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: ['req.headers.authorization', '*.token', '*.initData', '*.apiKey'],
});

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const allowedOrigins = new Set(
    env.CORS_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  if (env.WEB_ORIGIN) allowedOrigins.add(env.WEB_ORIGIN);

  app.enableCors({
    origin:
      env.NODE_ENV === 'production'
        ? (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
            if (
              !origin ||
              allowedOrigins.has(origin) ||
              /^https:\/\/[a-z0-9-]+\.rust-miniapp\.pages\.dev$/i.test(origin)
            ) {
              cb(null, true);
              return;
            }
            cb(new Error('Origin not allowed by CORS'), false);
          }
        : true,
    credentials: true,
  });
  app.enableShutdownHooks();
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  app.useGlobalInterceptors(new BigIntSerializerInterceptor());
  app.useGlobalFilters(new GlobalHttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  if (env.NODE_ENV !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Rust Companion SaaS API')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/v1/docs', app, document);
  }

  await app.listen(env.API_PORT, '127.0.0.1');
  const syncGateway = app.get(SyncGatewayService);
  await syncGateway.attach(app.getHttpServer());
  logger.info({ service: 'api', port: env.API_PORT }, 'Core API listening');
}

bootstrap().catch((err: unknown) => {
  logger.error({ service: 'api', err }, 'Failed to start Core API');
  process.exit(1);
});
