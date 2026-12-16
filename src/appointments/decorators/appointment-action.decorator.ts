import { SetMetadata } from '@nestjs/common';
import type { AppointmentAction } from '../../common/policies/appointment.policy.js';

export const APPOINTMENT_ACTION_KEY = 'appointmentAction';
export const RequireAppointmentAction = (
  action: AppointmentAction,
): ReturnType<typeof SetMetadata> => SetMetadata(APPOINTMENT_ACTION_KEY, action);
