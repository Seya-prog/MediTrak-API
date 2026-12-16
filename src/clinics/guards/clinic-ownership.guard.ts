import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClinicPolicy } from '../../common/policies/clinic.policy.js';
import type { AuthenticatedRequest } from '../../common/types/domain.types.js';
import { ClinicsService } from '../clinics.service.js';

@Injectable()
export class ClinicOwnershipGuard implements CanActivate {
  constructor(private readonly clinicsService: ClinicsService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const clinicId = Array.isArray(request.params.id)
      ? request.params.id[0]
      : request.params.id;
    const clinic = clinicId ? this.clinicsService.findRawById(clinicId) : undefined;

    if (!clinic || !ClinicPolicy.canManage(request.user, clinic)) {
      throw new NotFoundException('Clinic not found');
    }

    request.clinic = clinic;
    return true;
  }
}
