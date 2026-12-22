import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from './auth.types.js';
import { TokenService } from './token.service.js';

export type AuthenticatedRequest = Request & { user: AuthUser };

/** Requires `Authorization: Bearer <jwt>`; puts the verified user on `request.user`. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException({ error: 'unauthorized', message: 'Missing bearer token.' });
    }
    try {
      req.user = await this.tokens.verify(token);
      return true;
    } catch {
      throw new UnauthorizedException({ error: 'unauthorized', message: 'Invalid or expired token.' });
    }
  }
}
