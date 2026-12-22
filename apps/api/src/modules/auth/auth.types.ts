import type { Role } from '@krikbuzz/shared';

/** What the JWT carries (`sub` = user id). */
export interface JwtPayload {
  sub: string;
  role: Role;
  name: string;
}

/** Attached to `request.user` by JwtAuthGuard. */
export interface AuthUser {
  id: string;
  role: Role;
  name: string;
}
