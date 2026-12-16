import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class CreateAppointmentDto {
  @ApiProperty({ example: 'clinic-cardio-1' })
  @IsString()
  @MinLength(1)
  clinicId!: string;

  @ApiProperty({ example: 'Routine blood pressure and ECG checkup', minLength: 3, maxLength: 500 })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
