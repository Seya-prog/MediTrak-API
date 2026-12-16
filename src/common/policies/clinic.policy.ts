import type { AuthenticatedUser } from '../types/auth.types.js';
import type { Clinic } from '../types/domain.types.js';

export const ClinicPolicy = {
  canView(
    user: AuthenticatedUser | undefined,
    clinic: Pick<Clinic, 'isPublished' | 'leadDoctorId'>,
  ): boolean {
    if (clinic.isPublished) {
      return true;
    }

    if (!user) {
      return false;
    }

    if (user.roles.includes('staff')) {
      return true;
    }

    return user.roles.includes('doctor') && clinic.leadDoctorId === user.id;
  },

  canManage(
    user: AuthenticatedUser | undefined,
    clinic: Pick<Clinic, 'leadDoctorId'>,
  ): boolean {
    if (!user) {
      return false;
    }

    if (user.roles.includes('staff')) {
      return true;
    }

    return user.roles.includes('doctor') && clinic.leadDoctorId === user.id;
  },
} as const;
