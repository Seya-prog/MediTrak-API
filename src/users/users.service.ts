import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import type { AuthenticatedUser, Role } from '../common/types/auth.types.js';
import type { UserRecord } from './user.entity.js';

export const BCRYPT_COST = 12;

interface SeedUserSpec {
  id: string;
  name: string;
  email: string;
  password: string;
  roles: Role[];
}

const DEFAULT_SEED_USERS: SeedUserSpec[] = [
  {
    id: 'user-patient-1',
    name: 'Alice Patient',
    email: 'patient1@meditrack.local',
    password: 'Patient123!',
    roles: ['patient'],
  },
  {
    id: 'user-patient-2',
    name: 'Bob Patient',
    email: 'patient2@meditrack.local',
    password: 'Patient123!',
    roles: ['patient'],
  },
  {
    id: 'user-doctor-1',
    name: 'Dr. Clara Heart',
    email: 'doctor1@meditrack.local',
    password: 'Doctor123!',
    roles: ['doctor'],
  },
  {
    id: 'user-doctor-2',
    name: 'Dr. David Neuro',
    email: 'doctor2@meditrack.local',
    password: 'Doctor123!',
    roles: ['doctor'],
  },
  {
    id: 'user-staff-1',
    name: 'Sara Staff',
    email: 'staff@meditrack.local',
    password: 'Staff123!',
    roles: ['staff'],
  },
];

@Injectable()
export class UsersService implements OnModuleInit {
  private readonly logger = new Logger(UsersService.name);
  private readonly users: UserRecord[] = [];
  private readonly bcryptRounds: number;

  constructor(private readonly configService: ConfigService) {
    const configuredRounds = Number(this.configService.get<string>('BCRYPT_ROUNDS'));
    this.bcryptRounds =
      Number.isInteger(configuredRounds) && configuredRounds >= 4 && configuredRounds <= 14
        ? configuredRounds
        : BCRYPT_COST;
  }

  async onModuleInit(): Promise<void> {
    if (this.users.length > 0) {
      return;
    }

    const seeded = await Promise.all(
      DEFAULT_SEED_USERS.map(async (spec) => ({
        id: spec.id,
        name: spec.name,
        email: this.normalizeEmail(spec.email),
        passwordHash: await bcrypt.hash(spec.password, this.bcryptRounds),
        roles: [...spec.roles],
        refreshHash: null,
        createdAt: new Date().toISOString(),
      })),
    );
    this.users.push(...seeded);

    const seedStaffEmail = this.configService.get<string>('SEED_STAFF_EMAIL')?.trim();
    const seedStaffPassword = this.configService.get<string>('SEED_STAFF_PASSWORD')?.trim();

    if (seedStaffEmail && seedStaffPassword) {
      const normalized = this.normalizeEmail(seedStaffEmail);
      if (!this.findByEmail(normalized)) {
        this.users.push({
          id: `user-staff-${randomUUID().slice(0, 8)}`,
          name: 'Seeded Staff Admin',
          email: normalized,
          passwordHash: await bcrypt.hash(seedStaffPassword, this.bcryptRounds),
          roles: ['staff'],
          refreshHash: null,
          createdAt: new Date().toISOString(),
        });
        this.logger.log(`Seeded configured staff account: ${normalized}`);
      }
    }

    this.logger.log(`Initialized ${this.users.length} in-memory user accounts`);
  }

  normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  getBcryptRounds(): number {
    return this.bcryptRounds;
  }

  findByEmail(email: string): UserRecord | undefined {
    const normalized = this.normalizeEmail(email);
    return this.users.find((u) => u.email === normalized);
  }

  findById(id: string): UserRecord | undefined {
    return this.users.find((u) => u.id === id);
  }

  async createPatient(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<UserRecord> {
    const normalizedEmail = this.normalizeEmail(input.email);
    if (this.findByEmail(normalizedEmail)) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(input.password, this.bcryptRounds);
    const record: UserRecord = {
      id: `user-${randomUUID()}`,
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash,
      roles: ['patient'],
      refreshHash: null,
      createdAt: new Date().toISOString(),
    };

    this.users.push(record);
    return record;
  }

  setRefreshHash(userId: string, refreshHash: string | null): void {
    const user = this.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    user.refreshHash = refreshHash;
  }

  toSafeUser(user: UserRecord): AuthenticatedUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      roles: [...user.roles],
    };
  }

  getSafeProfile(userId: string): AuthenticatedUser {
    const user = this.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.toSafeUser(user);
  }
}
