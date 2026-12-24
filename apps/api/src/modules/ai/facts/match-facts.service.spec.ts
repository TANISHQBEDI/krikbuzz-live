import { FactSheetBuilder } from '../../../domain/facts/fact-sheet.js';
import { MatchEngine } from '../../../domain/simulator/match-engine.js';
import { DEMO_TEAMS } from '../../../domain/simulator/squads.js';
import type { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { MatchFactsService } from './match-facts.service.js';

/** A stand-in for Prisma holding one match and its balls, recording each ball query's `where`. */
function fakeDb() {
  const engine = MatchEngine.start({ oversPerInnings: 5, teams: DEMO_TEAMS, scriptCount: 5 }, 1);
  const all = Array.from({ length: 20 }, (_, i) => ({ ...engine.next(), seq: i + 1, matchId: 'demo' }));
  const state = { stored: 5 };
  const match = () => ({
    id: 'demo',
    teamA: 'India',
    teamB: 'Australia',
    oversPerInnings: 5,
    cycle: 1,
    lastSeq: state.stored,
  });
  const queries: Array<Record<string, unknown>> = [];
  const prisma = {
    match: { findUnique: async () => match() },
    ball: {
      findMany: async ({ where }: { where: { seq?: { gt: number } } }) => {
        queries.push(where);
        return all.slice(0, state.stored).filter((b) => !where.seq || b.seq > where.seq.gt);
      },
    },
  } as unknown as PrismaService;
  return { prisma, state, queries, all, match };
}

describe('MatchFactsService.current', () => {
  it('loads the whole loop once, then only the new balls, and builds the same sheet as a full load', async () => {
    const db = fakeDb();
    const facts = new MatchFactsService(db.prisma);

    await facts.current('demo');
    db.state.stored = 9;
    const sheet = await facts.current('demo');

    expect(db.queries).toEqual([
      { matchId: 'demo', cycle: 1 },
      { matchId: 'demo', cycle: 1, seq: { gt: 5 } },
    ]);
    expect(sheet).toEqual(new FactSheetBuilder(db.match(), db.all.slice(0, 9)).all().build());
  });

  it('makes no ball query when no ball has been added', async () => {
    const db = fakeDb();
    const facts = new MatchFactsService(db.prisma);
    await facts.current('demo');
    await facts.current('demo');
    expect(db.queries).toHaveLength(1);
  });
});
