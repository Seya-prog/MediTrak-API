import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from './common/decorators/public.decorator.js';

@ApiTags('Health')
@Controller()
export class AppController {
  @Public()
  @SkipThrottle()
  @Get()
  @ApiOperation({ summary: 'API status and health check' })
  @ApiResponse({ status: 200, description: 'MediTrack API is healthy' })
  getHealth(): { name: string; status: string; docs: string; timestamp: string } {
    return {
      name: 'MediTrack API',
      status: 'ok',
      docs: '/api/docs',
      timestamp: new Date().toISOString(),
    };
  }
}
