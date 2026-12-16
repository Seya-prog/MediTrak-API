import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { Role } from '../types/auth.types.js';
import { RolesGuard } from './roles.guard.js';

function createContext(roles?: Role[]): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({
        user: roles ? { id: 'u1', name: 'Test', email: 't@example.com', roles } : undefined,
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  it('allows requests when no @Roles metadata is set', () => {
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(undefined) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(createContext(['patient']))).toBe(true);
  });

  it('allows requests when user has at least one required role', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(['doctor', 'staff']),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(createContext(['doctor']))).toBe(true);
  });

  it('throws 403 ForbiddenException when caller role is not permitted', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(['doctor', 'staff']),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(() => guard.canActivate(createContext(['patient']))).toThrow(ForbiddenException);
  });
});
