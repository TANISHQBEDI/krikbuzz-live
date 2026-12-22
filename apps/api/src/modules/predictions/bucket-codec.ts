import type { Bucket } from '@krikbuzz/shared';
import type { Bucket as DbBucket } from '../../generated/prisma/client.js';

/** The API speaks "0-5" / "6-10" / "11+"; Prisma's enum identifiers can't contain those characters. */
const TO_DB: Record<Bucket, DbBucket> = { '0-5': 'B0_5', '6-10': 'B6_10', '11+': 'B11_PLUS' };
const FROM_DB: Record<DbBucket, Bucket> = { B0_5: '0-5', B6_10: '6-10', B11_PLUS: '11+' };

export const toDbBucket = (b: Bucket): DbBucket => TO_DB[b];
export const fromDbBucket = (b: DbBucket): Bucket => FROM_DB[b];
