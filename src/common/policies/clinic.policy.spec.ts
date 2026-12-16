import { describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../types/auth.types.js';
import { ClinicPolicy } from './clinic.policy.js';

const patient: AuthenticatedUser = {
  id: 'user-patient-1',
  name: 'Alice',
  email: 'patient1@meditrack.local',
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

describe('ClinicPolicy', () => {
  const publishedClinic = { isPublished: true, leadDoctorId: 'user-doctor-1' };
  const draftClinic = { isPublished: false, leadDoctorId: 'user-doctor-1' };

  describe('canView', () => {
    it('allows anyone (including anonymous) to view published clinics', () => {
      expect(ClinicPolicy.canView(undefined, publishedClinic)).toBe(true);
      expect(ClinicPolicy.canView(patient, publishedClinic)).toBe(true);
      expect(ClinicPolicy.canView(doctor2, publishedClinic)).toBe(true);
      expect(ClinicPolicy.canView(staff, publishedClinic)).toBe(true);
    });

    it('denies anonymous, patients, and non-owner doctors on unpublished drafts', () => {
      expect(ClinicPolicy.canView(undefined, draftClinic)).toBe(false);
      expect(ClinicPolicy.canView(patient, draftClinic)).toBe(false);
      expect(ClinicPolicy.canView(doctor2, draftClinic)).toBe(false);
    });

    it('allows owning doctor and staff to view unpublished drafts', () => {
      expect(ClinicPolicy.canView(doctor1, draftClinic)).toBe(true);
      expect(ClinicPolicy.canView(staff, draftClinic)).toBe(true);
    });
  });

  describe('canManage', () => {
    it('allows staff and owning doctor only', () => {
      expect(ClinicPolicy.canManage(staff, publishedClinic)).toBe(true);
      expect(ClinicPolicy.canManage(doctor1, publishedClinic)).toBe(true);
      expect(ClinicPolicy.canManage(doctor2, publishedClinic)).toBe(false);
      expect(ClinicPolicy.canManage(patient, publishedClinic)).toBe(false);
      expect(ClinicPolicy.canManage(undefined, publishedClinic)).toBe(false);
    });
  });
});
