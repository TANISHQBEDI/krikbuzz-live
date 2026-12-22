import { execSync } from 'node:child_process';
import pg from 'pg';

/**
 * Runs once before the contract tests: makes sure the test database exists and is fully migrated.
 * Tests use their own database (krikbuzz_test) and Redis db 1, so they never touch dev data.
 */
export default async function setup(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL!);
  const dbName = url.pathname.slice(1);

  const admin = new pg.Client({
    connectionString: Object.assign(new URL(url), { pathname: '/postgres' }).href,
  });
  await admin.connect();
  const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (!rowCount) await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  execSync('npx prisma migrate deploy', { stdio: 'inherit', env: process.env });
}
