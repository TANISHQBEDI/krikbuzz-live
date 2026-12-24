import type { AppConfig } from '../../config/app-config.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import { BallRetentionService } from './ball-retention.service.js';

function setup(keep: number) {
  const deletes: unknown[] = [];
  const prisma = {
    match: { findMany: async () => [{ id: 'demo', cycle: 40 }] },
    ball: {
      deleteMany: async (args: unknown) => {
        deletes.push(args);
        return { count: 7 };
      },
    },
  } as unknown as PrismaService;
  const config = { sim: { ballRetentionLoops: keep } } as unknown as AppConfig;
  return { service: new BallRetentionService(prisma, config), deletes };
}

describe('BallRetentionService', () => {
  it('deletes balls of loops older than the last N', async () => {
    const { service, deletes } = setup(10);
    await expect(service.prune()).resolves.toBe(7);
    expect(deletes).toEqual([{ where: { matchId: 'demo', cycle: { lt: 30 } } }]);
  });

  it('is off by default (0): no timer, nothing deleted at boot', () => {
    const { service, deletes } = setup(0);
    service.onApplicationBootstrap();
    expect(deletes).toEqual([]);
  });
});
