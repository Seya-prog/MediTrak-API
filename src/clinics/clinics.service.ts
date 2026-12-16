import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { ReadStream } from 'node:fs';
import { ClinicPolicy } from '../common/policies/clinic.policy.js';
import type { AuthenticatedUser } from '../common/types/auth.types.js';
import type { Clinic, ClinicWithSlots, Slot } from '../common/types/domain.types.js';
import { UploadsService } from '../uploads/uploads.service.js';
import type { CreateClinicDto } from './dto/create-clinic.dto.js';
import type { QueryClinicsDto } from './dto/query-clinics.dto.js';
import type { UpdateClinicDto } from './dto/update-clinic.dto.js';
import type { UpdateSlotDto } from './dto/update-slot.dto.js';

export interface PaginatedClinicsResult {
  items: Clinic[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class ClinicsService {
  private readonly clinics: Clinic[] = [
    {
      id: 'clinic-cardio-1',
      name: 'Heart & Vascular Outpatient Center',
      specialty: 'Cardiology',
      building: 'Building A',
      nextAvailableAt: '2026-12-20T09:00:00.000Z',
      isPublished: true,
      leadDoctorId: 'user-doctor-1',
    },
    {
      id: 'clinic-neuro-1',
      name: 'Neurology & Spine Clinic',
      specialty: 'Neurology',
      building: 'Building B',
      nextAvailableAt: '2026-12-21T11:00:00.000Z',
      isPublished: true,
      leadDoctorId: 'user-doctor-2',
    },
    {
      id: 'clinic-derm-draft',
      name: 'Dermatology Pilot Unit (Draft)',
      specialty: 'Dermatology',
      building: 'Building A',
      nextAvailableAt: '2026-12-25T14:00:00.000Z',
      isPublished: false,
      leadDoctorId: 'user-doctor-1',
    },
    {
      id: 'clinic-ortho-draft',
      name: 'Sports Orthopedics Lab (Draft)',
      specialty: 'Orthopedics',
      building: 'Building C',
      nextAvailableAt: '2026-12-26T10:00:00.000Z',
      isPublished: false,
      leadDoctorId: 'user-doctor-2',
    },
  ];

  private readonly slots: Slot[] = [
    {
      id: 'slot-cardio-1',
      clinicId: 'clinic-cardio-1',
      doctorName: 'Dr. Clara Heart',
      startsAt: '2026-12-20T09:00:00.000Z',
      endsAt: '2026-12-20T09:30:00.000Z',
      room: 'A-101',
    },
    {
      id: 'slot-cardio-2',
      clinicId: 'clinic-cardio-1',
      doctorName: 'Dr. Clara Heart',
      startsAt: '2026-12-20T10:00:00.000Z',
      endsAt: '2026-12-20T10:30:00.000Z',
      room: 'A-101',
    },
    {
      id: 'slot-neuro-1',
      clinicId: 'clinic-neuro-1',
      doctorName: 'Dr. David Neuro',
      startsAt: '2026-12-21T11:00:00.000Z',
      endsAt: '2026-12-21T11:45:00.000Z',
      room: 'B-202',
    },
    {
      id: 'slot-derm-1',
      clinicId: 'clinic-derm-draft',
      doctorName: 'Dr. Clara Heart',
      startsAt: '2026-12-25T14:00:00.000Z',
      endsAt: '2026-12-25T14:30:00.000Z',
      room: 'A-305',
    },
    {
      id: 'slot-ortho-1',
      clinicId: 'clinic-ortho-draft',
      doctorName: 'Dr. David Neuro',
      startsAt: '2026-12-26T10:00:00.000Z',
      endsAt: '2026-12-26T10:45:00.000Z',
      room: 'C-110',
    },
  ];

  constructor(private readonly uploadsService: UploadsService) {}

  findRawById(id: string): Clinic | undefined {
    return this.clinics.find((clinic) => clinic.id === id);
  }

  findAll(query: QueryClinicsDto, user?: AuthenticatedUser): PaginatedClinicsResult {
    const visible = this.clinics.filter((clinic) => ClinicPolicy.canView(user, clinic));

    const filtered = visible.filter((clinic) => {
      if (
        query.specialty &&
        clinic.specialty.toLowerCase() !== query.specialty.trim().toLowerCase()
      ) {
        return false;
      }

      if (
        query.building &&
        clinic.building.toLowerCase() !== query.building.trim().toLowerCase()
      ) {
        return false;
      }

      if (typeof query.isPublished === 'boolean' && clinic.isPublished !== query.isPublished) {
        return false;
      }

      if (query.search) {
        const needle = query.search.trim().toLowerCase();
        const haystack = `${clinic.name} ${clinic.specialty} ${clinic.building}`.toLowerCase();
        if (!haystack.includes(needle)) {
          return false;
        }
      }

      if (query.dateFrom) {
        if (Date.parse(clinic.nextAvailableAt) < Date.parse(query.dateFrom)) {
          return false;
        }
      }

      if (query.dateTo) {
        if (Date.parse(clinic.nextAvailableAt) > Date.parse(query.dateTo)) {
          return false;
        }
      }

      return true;
    });

    const sortBy = query.sortBy ?? 'nextAvailableAt';
    const direction = query.sortOrder === 'desc' ? -1 : 1;

    const sorted = [...filtered].sort((a, b) => {
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name) * direction;
      }
      return (Date.parse(a.nextAvailableAt) - Date.parse(b.nextAvailableAt)) * direction;
    });

    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const start = (page - 1) * limit;
    const items = sorted.slice(start, start + limit).map((clinic) => ({ ...clinic }));

    return {
      items,
      total: sorted.length,
      page,
      limit,
    };
  }

  findPublished(user?: AuthenticatedUser): Clinic[] {
    return this.clinics
      .filter((clinic) => clinic.isPublished && ClinicPolicy.canView(user, clinic))
      .map((clinic) => ({ ...clinic }));
  }

  findUpcoming(user?: AuthenticatedUser): Clinic[] {
    const now = Date.now();
    return [...this.clinics]
      .filter(
        (clinic) =>
          ClinicPolicy.canView(user, clinic) &&
          clinic.isPublished &&
          Date.parse(clinic.nextAvailableAt) >= now,
      )
      .sort((a, b) => Date.parse(a.nextAvailableAt) - Date.parse(b.nextAvailableAt))
      .map((clinic) => ({ ...clinic }));
  }

  findOne(id: string, user?: AuthenticatedUser): ClinicWithSlots {
    const clinic = this.findRawById(id);
    if (!clinic || !ClinicPolicy.canView(user, clinic)) {
      throw new NotFoundException('Clinic not found');
    }

    const clinicSlots = this.slots
      .filter((slot) => slot.clinicId === clinic.id)
      .map((slot) => ({ ...slot }));

    return {
      ...clinic,
      slots: clinicSlots,
    };
  }

  create(dto: CreateClinicDto, user: AuthenticatedUser): Clinic {
    const isStaff = user.roles.includes('staff');
    const isDoctor = user.roles.includes('doctor');

    if (!isStaff && !isDoctor) {
      throw new ForbiddenException('Only staff or doctors can create clinics');
    }

    const leadDoctorId = isStaff && dto.leadDoctorId ? dto.leadDoctorId : user.id;

    const created: Clinic = {
      id: `clinic-${randomUUID().slice(0, 8)}`,
      name: dto.name.trim(),
      specialty: dto.specialty.trim(),
      building: dto.building.trim(),
      nextAvailableAt: dto.nextAvailableAt,
      isPublished: dto.isPublished ?? false,
      leadDoctorId,
    };

    this.clinics.push(created);
    return { ...created };
  }

  update(id: string, dto: UpdateClinicDto, user: AuthenticatedUser): Clinic {
    const clinic = this.findRawById(id);
    if (!clinic || !ClinicPolicy.canManage(user, clinic)) {
      throw new NotFoundException('Clinic not found');
    }

    if (dto.name !== undefined) clinic.name = dto.name.trim();
    if (dto.specialty !== undefined) clinic.specialty = dto.specialty.trim();
    if (dto.building !== undefined) clinic.building = dto.building.trim();
    if (dto.nextAvailableAt !== undefined) clinic.nextAvailableAt = dto.nextAvailableAt;
    if (dto.isPublished !== undefined) clinic.isPublished = dto.isPublished;

    return { ...clinic };
  }

  updateSlot(
    clinicId: string,
    slotId: string,
    dto: UpdateSlotDto,
    user: AuthenticatedUser,
  ): Slot {
    const clinic = this.findRawById(clinicId);
    if (!clinic || !ClinicPolicy.canManage(user, clinic)) {
      throw new NotFoundException('Clinic not found');
    }

    const slot = this.slots.find(
      (candidate) => candidate.id === slotId && candidate.clinicId === clinic.id,
    );
    if (!slot) {
      throw new NotFoundException('Slot not found');
    }

    const nextStartsAt = dto.startsAt ?? slot.startsAt;
    const nextEndsAt = dto.endsAt ?? slot.endsAt;
    if (Date.parse(nextStartsAt) >= Date.parse(nextEndsAt)) {
      throw new BadRequestException('Slot startsAt must be earlier than endsAt');
    }

    if (dto.doctorName !== undefined) slot.doctorName = dto.doctorName.trim();
    slot.startsAt = nextStartsAt;
    slot.endsAt = nextEndsAt;
    if (dto.room !== undefined) slot.room = dto.room.trim();

    return { ...slot };
  }

  async remove(id: string, user: AuthenticatedUser): Promise<{ deleted: true; id: string }> {
    const index = this.clinics.findIndex((clinic) => clinic.id === id);
    const clinic = index >= 0 ? this.clinics[index] : undefined;

    if (!clinic || !ClinicPolicy.canManage(user, clinic)) {
      throw new NotFoundException('Clinic not found');
    }

    this.clinics.splice(index, 1);

    for (let i = this.slots.length - 1; i >= 0; i -= 1) {
      if (this.slots[i].clinicId === id) {
        this.slots.splice(i, 1);
      }
    }

    if (clinic.bannerFile) {
      await this.uploadsService.deleteFile(clinic.bannerFile.filename);
    }

    return { deleted: true, id };
  }

  async setBanner(
    id: string,
    file: Express.Multer.File | undefined,
    user: AuthenticatedUser,
  ): Promise<Clinic> {
    if (!file) {
      throw new BadRequestException('Banner image file is required');
    }

    const clinic = this.findRawById(id);
    if (!clinic || !ClinicPolicy.canManage(user, clinic)) {
      await this.uploadsService.deleteFile(file.filename);
      throw new NotFoundException('Clinic not found');
    }

    const processed = await this.uploadsService.validateAndProcessUpload(file, 'banner');
    const previousBanner = clinic.bannerFile?.filename;
    clinic.bannerFile = processed;

    if (previousBanner && previousBanner !== processed.filename) {
      await this.uploadsService.deleteFile(previousBanner);
    }

    return { ...clinic };
  }

  async getBannerStream(
    id: string,
    user?: AuthenticatedUser,
  ): Promise<{ stream: ReadStream; mimeType: string; filename: string }> {
    const clinic = this.findRawById(id);
    if (!clinic || !ClinicPolicy.canView(user, clinic) || !clinic.bannerFile) {
      throw new NotFoundException('Clinic banner not found');
    }

    const stream = await this.uploadsService.createFileReadStream(clinic.bannerFile.filename);
    return {
      stream,
      mimeType: clinic.bannerFile.mimeType,
      filename: clinic.bannerFile.filename,
    };
  }
}
