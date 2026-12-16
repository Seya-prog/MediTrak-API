import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../types/domain.types.js';

interface MulterLikeError extends Error {
  code?: string;
}

export interface ErrorResponseBody {
  statusCode: number;
  message: string | string[];
  requestId: string;
  timestamp: string;
}

function isMulterError(exception: unknown): exception is MulterLikeError {
  return (
    exception instanceof Error &&
    exception.name === 'MulterError' &&
    typeof (exception as MulterLikeError).code === 'string'
  );
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<AuthenticatedRequest>();
    const requestId = request?.requestId ?? 'unknown';
    const timestamp = new Date().toISOString();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (statusCode >= 500) {
        message = 'Internal server error';
        this.logger.error(
          `[${requestId}] ${request?.method ?? 'UNKNOWN'} ${request?.originalUrl ?? ''} -> ${statusCode}`,
          exception.stack,
        );
      } else if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (
        typeof exceptionResponse === 'object' &&
        exceptionResponse !== null &&
        'message' in exceptionResponse
      ) {
        const extracted = (exceptionResponse as { message: unknown }).message;
        if (typeof extracted === 'string' || Array.isArray(extracted)) {
          message = extracted as string | string[];
        } else {
          message = exception.message;
        }
      } else {
        message = exception.message;
      }
    } else if (isMulterError(exception)) {
      if (exception.code === 'LIMIT_FILE_SIZE') {
        statusCode = HttpStatus.PAYLOAD_TOO_LARGE;
        message = 'File size exceeds the 5 MB maximum limit';
      } else {
        statusCode = HttpStatus.BAD_REQUEST;
        message = 'Invalid file upload';
      }
    } else {
      const errorStack = exception instanceof Error ? exception.stack : String(exception);
      this.logger.error(
        `[${requestId}] Unhandled error on ${request?.method ?? 'UNKNOWN'} ${request?.originalUrl ?? ''}`,
        errorStack,
      );
      statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
      message = 'Internal server error';
    }

    const body: ErrorResponseBody = {
      statusCode,
      message,
      requestId,
      timestamp,
    };

    response.status(statusCode).json(body);
  }
}
