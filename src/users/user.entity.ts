import type { Role } from '../common/types/auth.types.js';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  roles: Role[];
  refreshHash: string | null;
  createdAt: string;
}
