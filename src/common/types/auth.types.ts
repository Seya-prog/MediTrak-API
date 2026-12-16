export type Role = 'patient' | 'doctor' | 'staff';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  roles: Role[];
}

export interface JwtPayload {
  sub: string;
  email: string;
  roles: Role[];
  tokenType: 'access' | 'refresh';
  iat?: number;
  exp?: number;
}
