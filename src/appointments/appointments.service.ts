import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { ReadStream } from 'node:fs';
import { ClinicsService } from '../clinics/clinics.service.js';
import { AppointmentPolicy } from '../common/policies/appointment.policy.js';
import type { AuthenticatedUser } from '../common/types/auth.types.js';
import type { Appointment, AppointmentStatus } from '../common/types/domain.types.js';
import { MailService } from '../mail/mail.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { UsersService } from '../users/users.service.js';
import type { CreateAppointmentDto } from './dto/create-appointment.dto.js';
import type { UpdateAppointmentStatusDto } from './dto/update-appointment-status.dto.js';

const VALID_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  BOOKED: ['CHECKED_IN', 'CANCELLED'],
  CHECKED_IN: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

@Injectable()
export class AppointmentsService {
  private readonly logger = new Logger(AppointmentsService.name);
  private readonly appointments: Appointment[] = [
    {
      id: 'appt-1',
      clinicId: 'clinic-cardio-1',
      patientId: 'user-patient-1',
      doctorId: 'user-doctor-1',
      reason: 'Annual cardiac wellness checkup',
      status: 'BOOKED',
      createdAt: '2026-12-10T08:00:00.000Z',
      updatedAt: '2026-12-10T08:00:00.000Z',
    },
    {
      id: 'appt-2',
      clinicId: 'clinic-cardio-1',
      patientId: 'user-patient-1',
      doctorId: 'user-doctor-1',
      reason: 'Follow-up ECG interpretation',
      status: 'COMPLETED',
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-02T10:30:00.000Z',
    },
    {
      id: 'appt-3',
      clinicId: 'clinic-neuro-1',
      patientId: 'user-patient-2',
      doctorId: 'user-doctor-2',
      reason: 'Recurring migraine consultation',
      status: 'BOOKED',
      createdAt: '2026-12-12T11:15:00.000Z',
      updatedAt: '2026-12-12T11:15:00.000Z',
    },
  ];

  constructor(
    private readonly clinicsService: ClinicsService,
    private readonly usersService: UsersService,
    private readonly uploadsService: UploadsService,
    private readonly mailService: MailService,
    private readonly realtimeGateway: RealtimeGateway,
  ) {}

  findRawById(id: string): Appointment | undefined {
    return this.appointments.find((item) => item.id === id);
  }

  findAllForUser(user: AuthenticatedUser): Appointment[] {
    if (user.roles.includes('staff')) {
      return this.appointments.map((item) => ({ ...item }));
    }

    if (user.roles.includes('doctor')) {
      return this.appointments
        .filter((item) => item.doctorId === user.id)
        .map((item) => ({ ...item }));
    }

    return this.appointments
      .filter((item) => item.patientId === user.id)
      .map((item) => ({ ...item }));
  }

  findOneForUser(id: string, user: AuthenticatedUser): Appointment {
    const appointment = this.findRawById(id);
    if (!appointment || !AppointmentPolicy.can(user, 'view', appointment)) {
      throw new NotFoundException('Appointment not found');
    }
    return { ...appointment };
  }

  book(dto: CreateAppointmentDto, user: AuthenticatedUser): Appointment {
    if (!user.roles.includes('patient')) {
      throw new ForbiddenException('Only patients can book appointments');
    }

    const clinic = this.clinicsService.findRawById(dto.clinicId);
    if (!clinic || !clinic.isPublished) {
      throw new NotFoundException('Clinic not found');
    }

    const now = new Date().toISOString();
    const appointment: Appointment = {
      id: `appt-${randomUUID().slice(0, 8)}`,
      clinicId: clinic.id,
      patientId: user.id,
      doctorId: clinic.leadDoctorId,
      reason: dto.reason.trim(),
      status: 'BOOKED',
      createdAt: now,
      updatedAt: now,
    };

    this.appointments.push(appointment);
    this.realtimeGateway.emitAppointmentEvent('appointment.created', appointment);
    return { ...appointment };
  }

  async updateStatus(
    id: string,
    dto: UpdateAppointmentStatusDto,
    user: AuthenticatedUser,
  ): Promise<Appointment> {
    const appointment = this.findRawById(id);
    if (!appointment || !AppointmentPolicy.can(user, 'updateStatus', appointment)) {
      throw new NotFoundException('Appointment not found');
    }

    const allowedNext = VALID_TRANSITIONS[appointment.status];
    if (!allowedNext.includes(dto.status)) {
      throw new ConflictException(
        `Invalid status transition from ${appointment.status} to ${dto.status}`,
      );
    }

    const previousStatus = appointment.status;
    appointment.status = dto.status;
    appointment.updatedAt = new Date().toISOString();

    await this.notifyPatientOfUpdate(appointment, previousStatus, user);
    this.realtimeGateway.emitAppointmentEvent('appointment.updated', appointment);
    return { ...appointment };
  }

  async cancel(id: string, user: AuthenticatedUser): Promise<Appointment> {
    const appointment = this.findRawById(id);
    if (!appointment || !AppointmentPolicy.can(user, 'cancel', appointment)) {
      throw new NotFoundException('Appointment not found');
    }

    if (appointment.status === 'COMPLETED') {
      throw new ConflictException('Completed appointments cannot be cancelled');
    }

    if (appointment.status === 'CANCELLED') {
      throw new ConflictException('Appointment is already cancelled');
    }

    const isStaff = user.roles.includes('staff');
    if (!isStaff && appointment.status !== 'BOOKED') {
      throw new ConflictException('Patients can only cancel BOOKED appointments');
    }

    const previousStatus = appointment.status;
    appointment.status = 'CANCELLED';
    appointment.updatedAt = new Date().toISOString();

    if (isStaff) {
      await this.notifyPatientOfUpdate(appointment, previousStatus, user);
    }

    this.realtimeGateway.emitAppointmentEvent('appointment.cancelled', appointment);
    return { ...appointment };
  }

  async attachReport(
    id: string,
    file: Express.Multer.File | undefined,
    user: AuthenticatedUser,
  ): Promise<Appointment> {
    if (!file) {
      throw new BadRequestException('Lab report file is required');
    }

    const appointment = this.findRawById(id);
    if (!appointment || !AppointmentPolicy.can(user, 'uploadReport', appointment)) {
      await this.uploadsService.deleteFile(file.filename);
      throw new NotFoundException('Appointment not found');
    }

    const metadata = await this.uploadsService.validateAndProcessUpload(file, 'report');
    const previousFile = appointment.reportFile?.filename;
    appointment.reportFile = metadata;
    appointment.updatedAt = new Date().toISOString();

    if (previousFile && previousFile !== metadata.filename) {
      await this.uploadsService.deleteFile(previousFile);
    }

    this.realtimeGateway.emitAppointmentEvent('appointment.reportUploaded', appointment);
    return { ...appointment };
  }

  async getReportStream(
    id: string,
    user: AuthenticatedUser,
  ): Promise<{ stream: ReadStream; mimeType: string; filename: string }> {
    const appointment = this.findRawById(id);
    if (!appointment || !AppointmentPolicy.can(user, 'downloadReport', appointment)) {
      throw new NotFoundException('Appointment not found');
    }

    if (!appointment.reportFile) {
      throw new NotFoundException('Lab report not found');
    }

    const stream = await this.uploadsService.createFileReadStream(
      appointment.reportFile.filename,
    );
    return {
      stream,
      mimeType: appointment.reportFile.mimeType,
      filename: appointment.reportFile.filename,
    };
  }

  private async notifyPatientOfUpdate(
    appointment: Appointment,
    previousStatus: AppointmentStatus,
    actor: AuthenticatedUser,
  ): Promise<void> {
    const patient = this.usersService.findById(appointment.patientId);
    if (!patient) {
      return;
    }

    const clinic = this.clinicsService.findRawById(appointment.clinicId);
    const doctor = this.usersService.findById(appointment.doctorId);

    try {
      await this.mailService.sendAppointmentUpdated(patient.email, {
        appointmentId: appointment.id,
        clinicName: clinic?.name ?? appointment.clinicId,
        doctorName: doctor?.name ?? appointment.doctorId,
        previousStatus,
        newStatus: appointment.status,
        updatedByRole: actor.roles.join(', '),
      });
    } catch (error: unknown) {
      const details = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Appointment update notification failed for ${appointment.id}: ${details}`,
      );
    }
  }
}
