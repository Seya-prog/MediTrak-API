import { Module } from '@nestjs/common';
import { UploadsModule } from '../uploads/uploads.module.js';
import { ClinicsController } from './clinics.controller.js';
import { ClinicsService } from './clinics.service.js';
import { ClinicOwnershipGuard } from './guards/clinic-ownership.guard.js';

@Module({
  imports: [UploadsModule],
  controllers: [ClinicsController],
  providers: [ClinicsService, ClinicOwnershipGuard],
  exports: [ClinicsService],
})
export class ClinicsModule {}
