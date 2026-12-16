import {
  GatewayTimeoutException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { TriageRequestDto } from './dto/triage-request.dto.js';

export type UrgencyLevel = 'routine' | 'soon' | 'urgent';

export interface TriageResponse {
  recommendedSpecialty: string;
  urgencyLevel: UrgencyLevel;
  summary: string;
  preVisitChecklist: string[];
  disclaimer: string;
  source: 'ai' | 'fallback';
  degraded: boolean;
}

interface ChatCompletionPayload {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

const MEDICAL_DISCLAIMER =
  'This triage guidance is informational only and does not replace a licensed clinician. Call emergency services immediately for severe or life-threatening symptoms.';

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly apiUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(private readonly configService: ConfigService) {
    this.apiUrl =
      this.configService.get<string>('AI_API_URL')?.trim() ||
      'https://api.openai.com/v1/chat/completions';
    this.apiKey = this.configService.get<string>('AI_API_KEY')?.trim() || '';
    this.model = this.configService.get<string>('AI_MODEL')?.trim() || 'gpt-4o-mini';
    const configuredTimeout = Number(this.configService.get<string>('AI_TIMEOUT_MS'));
    this.timeoutMs =
      Number.isFinite(configuredTimeout) && configuredTimeout >= 500
        ? configuredTimeout
        : 5000;
  }

  async triageSymptoms(dto: TriageRequestDto): Promise<TriageResponse> {
    if (!this.apiKey) {
      if (dto.strict) {
        throw new ServiceUnavailableException('AI triage provider is not configured');
      }
      return this.buildFallbackTriage(dto, false);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                'You are a clinical outpatient routing assistant. Respond ONLY with JSON containing keys: recommendedSpecialty (string), urgencyLevel ("routine"|"soon"|"urgent"), summary (string), preVisitChecklist (string[]).',
            },
            {
              role: 'user',
              content: JSON.stringify({
                symptoms: dto.symptoms,
                age: dto.age,
                durationDays: dto.durationDays,
              }),
            },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new ServiceUnavailableException(
          `AI provider responded with status ${response.status}`,
        );
      }

      const data = (await response.json()) as ChatCompletionPayload;
      const rawContent = data.choices?.[0]?.message?.content;
      if (!rawContent) {
        throw new ServiceUnavailableException('AI provider returned an empty response');
      }

      return this.parseProviderJson(rawContent);
    } catch (error: unknown) {
      const isTimeout =
        error instanceof Error &&
        (error.name === 'AbortError' || error.name === 'TimeoutError');

      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `AI triage request failed (${isTimeout ? 'timeout' : 'upstream error'}): ${message}`,
      );

      if (dto.strict) {
        if (isTimeout) {
          throw new GatewayTimeoutException('AI triage service timed out');
        }
        throw new ServiceUnavailableException('AI triage service is currently unavailable');
      }

      return this.buildFallbackTriage(dto, true);
    } finally {
      clearTimeout(timer);
    }
  }

  private parseProviderJson(rawContent: string): TriageResponse {
    const parsed = JSON.parse(rawContent) as Partial<{
      recommendedSpecialty: unknown;
      urgencyLevel: unknown;
      summary: unknown;
      preVisitChecklist: unknown;
    }>;

    const recommendedSpecialty =
      typeof parsed.recommendedSpecialty === 'string' && parsed.recommendedSpecialty.trim()
        ? parsed.recommendedSpecialty.trim()
        : 'General Medicine';

    const urgencyLevel: UrgencyLevel =
      parsed.urgencyLevel === 'urgent' ||
      parsed.urgencyLevel === 'soon' ||
      parsed.urgencyLevel === 'routine'
        ? parsed.urgencyLevel
        : 'routine';

    const summary =
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : 'Outpatient evaluation recommended based on reported symptoms.';

    const preVisitChecklist = Array.isArray(parsed.preVisitChecklist)
      ? parsed.preVisitChecklist.filter((item): item is string => typeof item === 'string')
      : ['Bring a list of current medications and recent lab results'];

    return {
      recommendedSpecialty,
      urgencyLevel,
      summary,
      preVisitChecklist,
      disclaimer: MEDICAL_DISCLAIMER,
      source: 'ai',
      degraded: false,
    };
  }

  private buildFallbackTriage(dto: TriageRequestDto, degraded: boolean): TriageResponse {
    const text = dto.symptoms.toLowerCase();

    let recommendedSpecialty = 'General Medicine';
    let urgencyLevel: UrgencyLevel = 'routine';

    if (/(chest|heart|palpitation|blood pressure|shortness of breath)/.test(text)) {
      recommendedSpecialty = 'Cardiology';
      urgencyLevel = /(chest pain|shortness of breath|faint)/.test(text) ? 'urgent' : 'soon';
    } else if (/(migraine|headache|numbness|seizure|dizziness|nerve)/.test(text)) {
      recommendedSpecialty = 'Neurology';
      urgencyLevel = /(seizure|sudden|slurred)/.test(text) ? 'urgent' : 'soon';
    } else if (/(rash|skin|itch|eczema|acne|lesion)/.test(text)) {
      recommendedSpecialty = 'Dermatology';
      urgencyLevel = 'routine';
    } else if (/(joint|knee|fracture|sprain|back pain|shoulder)/.test(text)) {
      recommendedSpecialty = 'Orthopedics';
      urgencyLevel = /(fracture|cannot walk)/.test(text) ? 'urgent' : 'soon';
    }

    return {
      recommendedSpecialty,
      urgencyLevel,
      summary: `Rule-based outpatient routing suggests ${recommendedSpecialty} (${urgencyLevel} priority).`,
      preVisitChecklist: [
        'Write down symptom onset, triggers, and severity over time',
        'Bring current medications, allergies, and prior diagnostic reports',
        'Arrive 15 minutes early for vitals and check-in',
      ],
      disclaimer: MEDICAL_DISCLAIMER,
      source: 'fallback',
      degraded,
    };
  }
}
