import { Module } from '@nestjs/common';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { MailModule } from '../mail/mail.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { UploadsModule } from '../uploads/uploads.module.js';
import { UsersModule } from '../users/users.module.js';
import { AppointmentsController } from './appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';
import { AppointmentPolicyGuard } from './guards/appointment-policy.guard.js';

@Module({
  imports: [ClinicsModule, UsersModule, UploadsModule, MailModule, RealtimeModule],
  controllers: [AppointmentsController],
  providers: [AppointmentsService, AppointmentPolicyGuard],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
