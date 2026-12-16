import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { ClinicsService } from '../clinics/clinics.service.js';
import type { AuthenticatedUser } from '../common/types/auth.types.js';
import type { MailService } from '../mail/mail.service.js';
import type { RealtimeGateway } from '../realtime/realtime.gateway.js';
import type { UploadsService } from '../uploads/uploads.service.js';
import type { UsersService } from '../users/users.service.js';
import { AppointmentsService } from './appointments.service.js';

const patient1: AuthenticatedUser = {
  id: 'user-patient-1',
  name: 'Alice Patient',
  email: 'patient1@meditrack.local',
  roles: ['patient'],
};

const doctor1: AuthenticatedUser = {
  id: 'user-doctor-1',
  name: 'Dr. Clara Heart',
  email: 'doctor1@meditrack.local',
  roles: ['doctor'],
};

const doctor2: AuthenticatedUser = {
  id: 'user-doctor-2',
  name: 'Dr. David Neuro',
  email: 'doctor2@meditrack.local',
  roles: ['doctor'],
};

const staff: AuthenticatedUser = {
  id: 'user-staff-1',
  name: 'Sara Staff',
  email: 'staff@meditrack.local',
  roles: ['staff'],
};

describe('AppointmentsService', () => {
  function createHarness() {
    const clinicsService = {
      findRawById: vi.fn().mockReturnValue({
        id: 'clinic-cardio-1',
        name: 'Heart Center',
        isPublished: true,
        leadDoctorId: 'user-doctor-1',
      }),
    } as unknown as ClinicsService;

    const usersService = {
      findById: vi.fn().mockImplementation((id: string) => ({
        id,
        name: id,
        email: `${id}@meditrack.local`,
      })),
    } as unknown as UsersService;

    const uploadsService = {
      deleteFile: vi.fn().mockResolvedValue(undefined),
      validateAndProcessUpload: vi.fn().mockResolvedValue({
        filename: 'report-1.pdf',
        mimeType: 'application/pdf',
        size: 1024,
        uploadedAt: new Date().toISOString(),
      }),
      createFileReadStream: vi.fn(),
    } as unknown as UploadsService;

    const mailService = {
      sendAppointmentUpdated: vi.fn().mockResolvedValue(undefined),
    } as unknown as MailService;

    const realtimeGateway = {
      emitAppointmentEvent: vi.fn(),
    } as unknown as RealtimeGateway;

    const service = new AppointmentsService(
      clinicsService,
      usersService,
      uploadsService,
      mailService,
      realtimeGateway,
    );

    return { service, uploadsService, mailService, realtimeGateway };
  }

  it('enforces valid state machine transitions BOOKED -> CHECKED_IN -> COMPLETED', async () => {
    const { service, mailService, realtimeGateway } = createHarness();

    await expect(
      service.updateStatus('appt-1', { status: 'COMPLETED' }, doctor1),
    ).rejects.toThrow(ConflictException);

    const checkedIn = await service.updateStatus('appt-1', { status: 'CHECKED_IN' }, doctor1);
    expect(checkedIn.status).toBe('CHECKED_IN');

    const completed = await service.updateStatus('appt-1', { status: 'COMPLETED' }, doctor1);
    expect(completed.status).toBe('COMPLETED');
    expect(mailService.sendAppointmentUpdated).toHaveBeenCalledTimes(2);
    expect(realtimeGateway.emitAppointmentEvent).toHaveBeenCalledTimes(2);
  });

  it('throws 409 ConflictException when cancelling a COMPLETED appointment even for staff', async () => {
    const { service } = createHarness();

    await expect(service.cancel('appt-2', patient1)).rejects.toThrow(ConflictException);
    await expect(service.cancel('appt-2', staff)).rejects.toThrow(ConflictException);
  });

  it('cleans up orphan uploaded file immediately when policy check fails in attachReport', async () => {
    const { service, uploadsService } = createHarness();
    const file = {
      filename: 'orphan-upload.pdf',
      path: '/tmp/orphan-upload.pdf',
      mimetype: 'application/pdf',
    } as Express.Multer.File;

    await expect(service.attachReport('appt-1', file, doctor2)).rejects.toThrow(
      NotFoundException,
    );
    expect(uploadsService.deleteFile).toHaveBeenCalledWith('orphan-upload.pdf');
  });

  it('deletes the previous report file when replacing an existing lab report', async () => {
    const { service, uploadsService } = createHarness();
    const validateSpy = uploadsService.validateAndProcessUpload as ReturnType<typeof vi.fn>;

    validateSpy.mockResolvedValueOnce({
      filename: 'old-report.pdf',
      mimeType: 'application/pdf',
      size: 100,
      uploadedAt: new Date().toISOString(),
    });
    await service.attachReport(
      'appt-1',
      { filename: 'old-report.pdf' } as Express.Multer.File,
      doctor1,
    );

    validateSpy.mockResolvedValueOnce({
      filename: 'new-report.pdf',
      mimeType: 'application/pdf',
      size: 200,
      uploadedAt: new Date().toISOString(),
    });
    await service.attachReport(
      'appt-1',
      { filename: 'new-report.pdf' } as Express.Multer.File,
      doctor1,
    );

    expect(uploadsService.deleteFile).toHaveBeenCalledWith('old-report.pdf');
  });
});
