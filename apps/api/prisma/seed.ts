import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

const rootEnv = resolve(import.meta.dirname, '../../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

/** Idempotent: safe to run on every deploy. The admin user is seeded by the API at boot (needs bcrypt). */
async function main(): Promise<void> {
  const oversPerInnings = Number(process.env.OVERS_PER_INNINGS ?? 5);
  await prisma.match.upsert({
    where: { id: 'demo' },
    create: {
      id: 'demo',
      name: 'India vs Australia (Demo)',
      teamA: 'India',
      teamB: 'Australia',
      oversPerInnings,
    },
    update: { oversPerInnings },
  });
  console.log(`Seeded match "demo" (${oversPerInnings} overs per innings)`);
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
