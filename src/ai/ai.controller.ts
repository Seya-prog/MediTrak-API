import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AiService, type TriageResponse } from './ai.service.js';
import { TriageRequestDto } from './dto/triage-request.dto.js';

@ApiTags('AI Clinical Assistant')
@ApiBearerAuth()
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('triage')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @ApiOperation({
    summary: 'Suggest outpatient clinic specialty and pre-visit checklist with timeout & fallback',
  })
  @ApiResponse({ status: 200, description: 'Triage recommendation generated' })
  @ApiResponse({ status: 400, description: 'Invalid request payload' })
  @ApiResponse({ status: 503, description: 'Upstream AI unavailable (strict mode)' })
  @ApiResponse({ status: 504, description: 'Upstream AI timed out (strict mode)' })
  triage(@Body() dto: TriageRequestDto): Promise<TriageResponse> {
    return this.aiService.triageSymptoms(dto);
  }
}
