import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@krikbuzz/shared';
import type { AuthenticatedRequest } from './jwt-auth.guard.js';

/** `@Roles('admin')` metadata, read by RolesGuard. */
export const Roles = Reflector.createDecorator<Role[]>();

/** Runs after JwtAuthGuard. No @Roles on the route = any signed-in user. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride(Roles, [ctx.getHandler(), ctx.getClass()]);
    if (!required?.length) return true;
    const { user } = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!required.includes(user.role)) {
      throw new ForbiddenException({
        error: 'forbidden',
        message: `Requires role: ${required.join(' or ')}.`,
      });
    }
    return true;
  }
}
