import { FactSheetBuilder } from '../../../domain/facts/fact-sheet.js';
import { checkGrounded } from '../../../domain/grounding.js';
import { MatchEngine } from '../../../domain/simulator/match-engine.js';
import { DEMO_TEAMS } from '../../../domain/simulator/squads.js';
import { ROSTER } from '../roster.js';
import { fallbackSummary, summaryKey } from './innings-summary.service.js';

describe('fallbackSummary', () => {
  for (const cycle of [1, 2, 3]) {
    it(`loop ${cycle}: a summary and exactly 3 highlights, all grounded in the innings facts`, () => {
      const engine = MatchEngine.start({ oversPerInnings: 5, teams: DEMO_TEAMS, scriptCount: 5 }, cycle);
      const balls = [];
      for (let seq = 1; ; seq++) {
        const d = engine.next();
        balls.push({ ...d, seq });
        if (d.matchCompleted) break;
      }
      const match = { teamA: 'India', teamB: 'Australia', oversPerInnings: 5 };
      for (const innings of [1, 2]) {
        const sheet = new FactSheetBuilder(
          match,
          balls.filter((b) => b.innings <= innings),
        )
          .all()
          .onlyInnings(innings)
          .build();
        const draft = fallbackSummary(sheet);
        expect(draft.highlights).toHaveLength(3);
        // innings 1 says how many the chasing side needs (runs + 1): derived, so allow it explicitly
        const extra = [`${sheet.innings[0]!.score!.runs + 1}`];
        for (const text of [draft.summary, ...draft.highlights]) {
          expect(checkGrounded(text, { facts: sheet, roster: ROSTER, alsoAllowed: extra })).toEqual({
            ok: true,
          });
        }
      }
    });
  }
});

describe('summaryKey', () => {
  const sheet = (seq: number) =>
    ({
      match: { teams: ['India', 'Australia'], oversPerInnings: 5, playersPerSide: 11 },
      asOf: { seq, innings: 1, overs: '5.0' },
      innings: [],
    }) as unknown as Parameters<typeof summaryKey>[0];

  it('is the same for the same innings on a later loop (only asOf differs)', () => {
    expect(summaryKey(sheet(30))).toBe(summaryKey(sheet(5030)));
  });

  it('differs when the facts differ, and never collides with commentary keys', () => {
    const other = { ...sheet(30), match: { ...sheet(30).match, oversPerInnings: 6 } };
    expect(summaryKey(other)).not.toBe(summaryKey(sheet(30)));
    expect(summaryKey(sheet(30))).toMatch(/^summary:[0-9a-f]{64}$/);
  });
});
