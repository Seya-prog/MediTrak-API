import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AppointmentPolicy,
  type AppointmentAction,
} from '../../common/policies/appointment.policy.js';
import type { AuthenticatedRequest } from '../../common/types/domain.types.js';
import { AppointmentsService } from '../appointments.service.js';
import { APPOINTMENT_ACTION_KEY } from '../decorators/appointment-action.decorator.js';

@Injectable()
export class AppointmentPolicyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly appointmentsService: AppointmentsService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const action = this.reflector.getAllAndOverride<AppointmentAction | undefined>(
      APPOINTMENT_ACTION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!action) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const appointmentId = Array.isArray(request.params.id)
      ? request.params.id[0]
      : request.params.id;
    const appointment = appointmentId
      ? this.appointmentsService.findRawById(appointmentId)
      : undefined;

    if (!appointment || !AppointmentPolicy.can(request.user, action, appointment)) {
      throw new NotFoundException('Appointment not found');
    }

    request.appointment = appointment;
    return true;
  }
}
