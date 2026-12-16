import type { AuthenticatedUser } from '../types/auth.types.js';
import type { Appointment } from '../types/domain.types.js';

export type AppointmentAction =
  | 'view'
  | 'cancel'
  | 'updateStatus'
  | 'uploadReport'
  | 'downloadReport';

export const AppointmentPolicy = {
  can(
    user: AuthenticatedUser | undefined,
    action: AppointmentAction,
    appointment: Pick<Appointment, 'patientId' | 'doctorId'>,
  ): boolean {
    if (!user) {
      return false;
    }

    const isStaff = user.roles.includes('staff');
    const isOwnerPatient =
      user.roles.includes('patient') && appointment.patientId === user.id;
    const isAssignedDoctor =
      user.roles.includes('doctor') && appointment.doctorId === user.id;

    switch (action) {
      case 'view':
        return isStaff || isOwnerPatient || isAssignedDoctor;
      case 'cancel':
        return isStaff || isOwnerPatient;
      case 'updateStatus':
        return isStaff || isAssignedDoctor;
      case 'uploadReport':
        return isStaff || isAssignedDoctor;
      case 'downloadReport':
        return isStaff || isOwnerPatient || isAssignedDoctor;
      default: {
        const _exhaustive: never = action;
        return _exhaustive;
      }
    }
  },
} as const;
