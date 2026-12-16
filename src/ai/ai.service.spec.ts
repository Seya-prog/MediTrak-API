import { GatewayTimeoutException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiService } from './ai.service.js';

function createConfig(overrides: Record<string, string | undefined> = {}): ConfigService {
  return {
    get: (key: string) => overrides[key],
  } as unknown as ConfigService;
}

describe('AiService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns rule-based fallback triage when AI_API_KEY is not configured', async () => {
    const service = new AiService(createConfig());
    const result = await service.triageSymptoms({
      symptoms: 'Frequent migraine headaches and mild dizziness',
    });

    expect(result.source).toBe('fallback');
    expect(result.degraded).toBe(false);
    expect(result.recommendedSpecialty).toBe('Neurology');
    expect(result.disclaimer.length).toBeGreaterThan(10);
  });

  it('parses valid structured JSON when upstream AI service succeeds', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  recommendedSpecialty: 'Cardiology',
                  urgencyLevel: 'soon',
                  summary: 'Recommend outpatient cardiac evaluation.',
                  preVisitChecklist: ['Bring blood pressure log'],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const service = new AiService(
      createConfig({ AI_API_KEY: 'test-key', AI_TIMEOUT_MS: '1000' }),
    );
    const result = await service.triageSymptoms({ symptoms: 'Occasional palpitations' });

    expect(result.source).toBe('ai');
    expect(result.degraded).toBe(false);
    expect(result.recommendedSpecialty).toBe('Cardiology');
    expect(result.urgencyLevel).toBe('soon');
  });

  it('handles upstream timeout via AbortController (degraded fallback vs strict 504)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        }),
    );

    const service = new AiService(
      createConfig({ AI_API_KEY: 'test-key', AI_TIMEOUT_MS: '500' }),
    );

    const degradedResult = await service.triageSymptoms({
      symptoms: 'Chest tightness during walking',
    });
    expect(degradedResult.source).toBe('fallback');
    expect(degradedResult.degraded).toBe(true);
    expect(degradedResult.recommendedSpecialty).toBe('Cardiology');

    await expect(
      service.triageSymptoms({
        symptoms: 'Chest tightness during walking',
        strict: true,
      }),
    ).rejects.toThrow(GatewayTimeoutException);
  });

  it('handles upstream 500 error cleanly (strict mode throws 503)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('upstream error', { status: 500 }),
    );

    const service = new AiService(
      createConfig({ AI_API_KEY: 'test-key', AI_TIMEOUT_MS: '1000' }),
    );

    await expect(
      service.triageSymptoms({
        symptoms: 'Persistent skin rash on arms',
        strict: true,
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
