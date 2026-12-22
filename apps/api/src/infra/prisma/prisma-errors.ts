import { Prisma } from '../../generated/prisma/client.js';

/** Postgres unique-constraint violation, as reported by Prisma (P2002). */
export function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}
