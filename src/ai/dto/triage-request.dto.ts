import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class TriageRequestDto {
  @ApiProperty({
    example: 'Mild chest tightness during brisk walking and occasional palpitations',
    minLength: 5,
    maxLength: 1000,
  })
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  symptoms!: string;

  @ApiPropertyOptional({ example: 38, minimum: 0, maximum: 120 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  age?: number;

  @ApiPropertyOptional({ example: 3, minimum: 0, maximum: 365 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  durationDays?: number;

  @ApiPropertyOptional({
    description: 'When true, fail with 503/504 instead of falling back if upstream AI is unavailable',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  strict?: boolean;
}
