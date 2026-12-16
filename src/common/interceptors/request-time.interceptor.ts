import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';
import type { AuthenticatedRequest } from '../types/domain.types.js';

@Injectable()
export class RequestTimeInterceptor implements NestInterceptor {
  private readonly logger = new Logger(RequestTimeInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const startedAt = performance.now();
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const response = context.switchToHttp().getResponse<Response>();

    return next.handle().pipe(
      finalize(() => {
        const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
        const requestId = request.requestId ?? 'unknown';
        this.logger.log(
          `[${requestId}] <-- ${request.method} ${request.originalUrl} ${response.statusCode} (${durationMs}ms)`,
        );
      }),
    );
  }
}
