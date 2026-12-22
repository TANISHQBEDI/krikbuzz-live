import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Local development convenience: load the repo-root .env if it exists.
 * Must be the first import of an entrypoint. In Docker/production, variables come from the environment.
 */
const rootEnv = resolve(import.meta.dirname, '../../../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
