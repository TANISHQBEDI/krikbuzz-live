import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@krikbuzz/shared';
import { RolesGuard } from './roles.guard.js';

function ctxFor(role: Role): ExecutionContext {
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', role, name: 'U' } }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const reflectorReturning = (roles: Role[] | undefined) =>
    ({ getAllAndOverride: () => roles }) as unknown as Reflector;

  it('allows any signed-in user when the route declares no roles', () => {
    expect(new RolesGuard(reflectorReturning(undefined)).canActivate(ctxFor('fan'))).toBe(true);
    expect(new RolesGuard(reflectorReturning([])).canActivate(ctxFor('fan'))).toBe(true);
  });

  it('allows an admin on an admin route', () => {
    expect(new RolesGuard(reflectorReturning(['admin'])).canActivate(ctxFor('admin'))).toBe(true);
  });

  it('forbids a fan on an admin route', () => {
    expect(() => new RolesGuard(reflectorReturning(['admin'])).canActivate(ctxFor('fan'))).toThrow(
      ForbiddenException,
    );
  });
});
