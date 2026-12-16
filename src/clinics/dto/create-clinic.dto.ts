import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateClinicDto {
  @ApiProperty({ example: 'Outpatient Pediatrics Clinic' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'Pediatrics' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  specialty!: string;

  @ApiProperty({ example: 'Building D' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  building!: string;

  @ApiProperty({ example: '2026-12-20T09:00:00.000Z' })
  @IsISO8601()
  nextAvailableAt!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;

  @ApiPropertyOptional({
    description: 'Lead doctor ID (honored for staff; doctors automatically own clinics they create)',
    example: 'user-doctor-1',
  })
  @IsOptional()
  @IsString()
  leadDoctorId?: string;
}
