import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import type { AppointmentStatus } from '../../common/types/domain.types.js';

const ALL_STATUSES: AppointmentStatus[] = [
  'BOOKED',
  'CHECKED_IN',
  'COMPLETED',
  'CANCELLED',
];

export class UpdateAppointmentStatusDto {
  @ApiProperty({ enum: ALL_STATUSES, example: 'CHECKED_IN' })
  @IsIn(ALL_STATUSES)
  status!: AppointmentStatus;
}
