import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateClinicDto {
  @ApiPropertyOptional({ example: 'Updated Cardiology Center' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 'Cardiology' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  specialty?: string;

  @ApiPropertyOptional({ example: 'Building A - Floor 3' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  building?: string;

  @ApiPropertyOptional({ example: '2026-12-22T10:30:00.000Z' })
  @IsOptional()
  @IsISO8601()
  nextAvailableAt?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}
