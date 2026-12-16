import type { Request } from 'express';
import type { AuthenticatedUser } from './auth.types.js';

export interface FileMetadata {
  filename: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
}

export interface Clinic {
  id: string;
  name: string;
  specialty: string;
  building: string;
  nextAvailableAt: string;
  isPublished: boolean;
  leadDoctorId: string;
  bannerFile?: FileMetadata;
}

export interface Slot {
  id: string;
  clinicId: string;
  doctorName: string;
  startsAt: string;
  endsAt: string;
  room: string;
}

export interface ClinicWithSlots extends Clinic {
  slots: Slot[];
}

export type AppointmentStatus = 'BOOKED' | 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED';

export interface Appointment {
  id: string;
  clinicId: string;
  patientId: string;
  doctorId: string;
  reason: string;
  status: AppointmentStatus;
  reportFile?: FileMetadata;
  createdAt: string;
  updatedAt: string;
}

export interface AuthenticatedRequest extends Request {
  requestId?: string;
  user?: AuthenticatedUser;
  clinic?: Clinic;
  appointment?: Appointment;
}
