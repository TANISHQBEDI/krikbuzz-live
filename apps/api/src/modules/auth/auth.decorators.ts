import { applyDecorators, createParamDecorator, type ExecutionContext, UseGuards } from '@nestjs/common';
import type { Role } from '@krikbuzz/shared';
import type { AuthUser } from './auth.types.js';
import type { AuthenticatedRequest } from './jwt-auth.guard.js';
import { JwtAuthGuard, OptionalJwtAuthGuard } from './jwt-auth.guard.js';
import { Roles, RolesGuard } from './roles.guard.js';

/**
 * `@Auth()` = any signed-in user; `@Auth('admin')` = admins only.
 * Guards run as a chain (PATTERNS B4): JwtAuthGuard → 401, then RolesGuard → 403.
 */
export function Auth(...roles: Role[]) {
  return applyDecorators(Roles(roles), UseGuards(JwtAuthGuard, RolesGuard));
}

/** Signed-in or anonymous: `@CurrentUser()` is then `AuthUser | undefined`. An invalid token is still a 401. */
export function OptionalAuth() {
  return UseGuards(OptionalJwtAuthGuard);
}

/** Injects the signed-in user: `create(@CurrentUser() user: AuthUser)`. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser =>
    ctx.switchToHttp().getRequest<AuthenticatedRequest>().user,
);
