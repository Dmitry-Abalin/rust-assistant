import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class GlobalHttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'Internal server error';
    let details: Record<string, unknown> = {};

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (typeof body === 'object' && body !== null) {
        const obj = body as Record<string, unknown>;
        message = typeof obj['message'] === 'string' ? obj['message'] : Array.isArray(obj['message']) ? obj['message'].join('; ') : exception.message;
        code = typeof obj['code'] === 'string' ? obj['code'] : `HTTP_${status}`;
        if (typeof obj['details'] === 'object' && obj['details'] !== null) {
          details = obj['details'] as Record<string, unknown>;
        }
      }
    } else {
      console.error('[UnhandledException]', exception);
    }

    res.status(status).json({
      error: {
        code,
        message,
        details,
      },
    });
  }
}
