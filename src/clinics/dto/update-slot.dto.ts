import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateSlotDto {
  @ApiPropertyOptional({ example: 'Dr. Clara Heart' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  doctorName?: string;

  @ApiPropertyOptional({ example: '2026-12-21T09:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  startsAt?: string;

  @ApiPropertyOptional({ example: '2026-12-21T09:30:00.000Z' })
  @IsOptional()
  @IsISO8601()
  endsAt?: string;

  @ApiPropertyOptional({ example: 'Room 204' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  room?: string;
}
