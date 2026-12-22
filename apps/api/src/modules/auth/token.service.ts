import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthUser, JwtPayload } from './auth.types.js';

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  sign(user: AuthUser): Promise<string> {
    const payload: JwtPayload = { sub: user.id, role: user.role, name: user.name };
    return this.jwt.signAsync(payload);
  }

  /** Throws on a bad signature, wrong algorithm or expiry. */
  async verify(token: string): Promise<AuthUser> {
    const p = await this.jwt.verifyAsync<JwtPayload>(token, { algorithms: ['HS256'] });
    if (!p.sub || (p.role !== 'fan' && p.role !== 'admin')) throw new Error('malformed token');
    return { id: p.sub, role: p.role, name: p.name };
  }
}
