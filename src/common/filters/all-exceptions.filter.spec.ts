import { ArgumentsHost, BadRequestException, HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AllExceptionsFilter, type ErrorResponseBody } from './all-exceptions.filter.js';

function createMockHost(requestId = 'req-test-123') {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ requestId, method: 'GET', originalUrl: '/api/test' }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();

  it('formats 4xx HttpExceptions consistently with requestId and timestamp', () => {
    const { host, status, json } = createMockHost('req-400');
    filter.catch(new BadRequestException(['email must be an email']), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    const body = json.mock.calls[0][0] as ErrorResponseBody;
    expect(body.statusCode).toBe(400);
    expect(body.message).toEqual(['email must be an email']);
    expect(body.requestId).toBe('req-400');
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  it('maps Multer LIMIT_FILE_SIZE to 413 Payload Too Large', () => {
    const { host, status, json } = createMockHost('req-413');
    const multerErr = Object.assign(new Error('File too large'), {
      name: 'MulterError',
      code: 'LIMIT_FILE_SIZE',
    });

    filter.catch(multerErr, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.PAYLOAD_TOO_LARGE);
    const body = json.mock.calls[0][0] as ErrorResponseBody;
    expect(body.statusCode).toBe(413);
    expect(body.requestId).toBe('req-413');
  });

  it('hides internal error messages and stack traces on unhandled 500 errors', () => {
    const { host, status, json } = createMockHost('req-500');
    filter.catch(new Error('Database password leaked in internal crash'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = json.mock.calls[0][0] as ErrorResponseBody;
    expect(body).toMatchObject({
      statusCode: 500,
      message: 'Internal server error',
      requestId: 'req-500',
    });
    expect(JSON.stringify(body)).not.toContain('Database password');
    expect(JSON.stringify(body)).not.toContain('at ');
  });
});
