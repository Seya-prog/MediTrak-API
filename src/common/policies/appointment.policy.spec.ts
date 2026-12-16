import { describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../types/auth.types.js';
import { AppointmentPolicy } from './appointment.policy.js';

const patient1: AuthenticatedUser = {
  id: 'user-patient-1',
  name: 'Alice',
  email: 'patient1@meditrack.local',
  roles: ['patient'],
};

const patient2: AuthenticatedUser = {
  id: 'user-patient-2',
  name: 'Bob',
  email: 'patient2@meditrack.local',
  roles: ['patient'],
};

const doctor1: AuthenticatedUser = {
  id: 'user-doctor-1',
  name: 'Dr. Clara',
  email: 'doctor1@meditrack.local',
  roles: ['doctor'],
};

const doctor2: AuthenticatedUser = {
  id: 'user-doctor-2',
  name: 'Dr. David',
  email: 'doctor2@meditrack.local',
  roles: ['doctor'],
};

const staff: AuthenticatedUser = {
  id: 'user-staff-1',
  name: 'Sara',
  email: 'staff@meditrack.local',
  roles: ['staff'],
};

describe('AppointmentPolicy', () => {
  const appt = { patientId: 'user-patient-1', doctorId: 'user-doctor-1' };

  it('denies unauthenticated users for every action', () => {
    expect(AppointmentPolicy.can(undefined, 'view', appt)).toBe(false);
    expect(AppointmentPolicy.can(undefined, 'cancel', appt)).toBe(false);
    expect(AppointmentPolicy.can(undefined, 'updateStatus', appt)).toBe(false);
    expect(AppointmentPolicy.can(undefined, 'uploadReport', appt)).toBe(false);
    expect(AppointmentPolicy.can(undefined, 'downloadReport', appt)).toBe(false);
  });

  it('enforces patient ownership for view, cancel, and downloadReport', () => {
    expect(AppointmentPolicy.can(patient1, 'view', appt)).toBe(true);
    expect(AppointmentPolicy.can(patient1, 'cancel', appt)).toBe(true);
    expect(AppointmentPolicy.can(patient1, 'downloadReport', appt)).toBe(true);
    expect(AppointmentPolicy.can(patient1, 'updateStatus', appt)).toBe(false);
    expect(AppointmentPolicy.can(patient1, 'uploadReport', appt)).toBe(false);

    expect(AppointmentPolicy.can(patient2, 'view', appt)).toBe(false);
    expect(AppointmentPolicy.can(patient2, 'cancel', appt)).toBe(false);
    expect(AppointmentPolicy.can(patient2, 'downloadReport', appt)).toBe(false);
  });

  it('enforces assigned doctor permissions and denies cancel for doctors', () => {
    expect(AppointmentPolicy.can(doctor1, 'view', appt)).toBe(true);
    expect(AppointmentPolicy.can(doctor1, 'updateStatus', appt)).toBe(true);
    expect(AppointmentPolicy.can(doctor1, 'uploadReport', appt)).toBe(true);
    expect(AppointmentPolicy.can(doctor1, 'downloadReport', appt)).toBe(true);
    expect(AppointmentPolicy.can(doctor1, 'cancel', appt)).toBe(false);

    expect(AppointmentPolicy.can(doctor2, 'view', appt)).toBe(false);
    expect(AppointmentPolicy.can(doctor2, 'updateStatus', appt)).toBe(false);
    expect(AppointmentPolicy.can(doctor2, 'uploadReport', appt)).toBe(false);
    expect(AppointmentPolicy.can(doctor2, 'downloadReport', appt)).toBe(false);
  });

  it('allows staff across all actions', () => {
    expect(AppointmentPolicy.can(staff, 'view', appt)).toBe(true);
    expect(AppointmentPolicy.can(staff, 'cancel', appt)).toBe(true);
    expect(AppointmentPolicy.can(staff, 'updateStatus', appt)).toBe(true);
    expect(AppointmentPolicy.can(staff, 'uploadReport', appt)).toBe(true);
    expect(AppointmentPolicy.can(staff, 'downloadReport', appt)).toBe(true);
  });
});
