import { CallHandler, ExecutionContext, Logger } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { RequestTimeInterceptor } from './request-time.interceptor.js';

describe('RequestTimeInterceptor', () => {
  it('passes through handler result and logs request duration with requestId', async () => {
    const logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const interceptor = new RequestTimeInterceptor();

    const context = {
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => ({
          requestId: 'req-timing-1',
          method: 'GET',
          originalUrl: '/api/clinics',
        }),
        getResponse: () => ({ statusCode: 200 }),
      }),
    } as unknown as ExecutionContext;

    const next: CallHandler = {
      handle: () => of({ ok: true }),
    };

    const result = await lastValueFrom(interceptor.intercept(context, next));
    expect(result).toEqual({ ok: true });
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('[req-timing-1]'));
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('GET /api/clinics 200'));
    logSpy.mockRestore();
  });
});
