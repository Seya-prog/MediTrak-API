import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../types/domain.types.js';

@Injectable()
export class LoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
    const requestId = req.requestId ?? 'unknown';
    this.logger.log(`[${requestId}] --> ${req.method} ${req.originalUrl}`);
    next();
  }
}
