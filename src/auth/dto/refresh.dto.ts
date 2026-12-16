import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class RefreshDto {
  @ApiProperty({ description: 'Rotating refresh JWT issued by /api/auth/login or /api/auth/refresh' })
  @IsString()
  @MinLength(1)
  refreshToken!: string;
}
