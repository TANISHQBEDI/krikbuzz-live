import type { BallMessage, ChatMessageEvent } from '@krikbuzz/shared';
import { describe, expect, it } from 'vitest';
import { feedReducer, initialFeed, MAX_BALLS, oversOfCurrentInnings, type FeedState } from './feed-reducer';

function ball(
  seq: number,
  over: number,
  ballInOver: number,
  innings = 1,
  extra: Partial<BallMessage> = {},
): BallMessage {
  return {
    type: 'ball',
    seq,
    matchId: 'demo',
    innings,
    over,
    ballInOver,
    battingTeam: 'Mumbai',
    batter: 'A',
    nonStriker: 'B',
    bowler: 'C',
    runs: 1,
    extras: 0,
    extraType: null,
    isLegal: true,
    wicket: null,
    commentary: null,
    score: { runs: seq, wickets: 0, overs: `${over}.${ballInOver}`, runRate: 6 },
    ts: '2026-12-23T00:00:00.000Z',
    ...extra,
  };
}

const run = (...actions: Parameters<typeof feedReducer>[1][]): FeedState =>
  actions.reduce(feedReducer, initialFeed);

describe('feedReducer: balls', () => {
  it('appends balls in seq order and tracks lastSeq', () => {
    const s = run(ball(1, 0, 1), ball(2, 0, 2));
    expect(s.balls.map((b) => b.seq)).toEqual([1, 2]);
    expect(s.lastSeq).toBe(2);
  });

  it('drops a ball it already has (replay overlapping history), keeping the same state object', () => {
    const s1 = run(ball(1, 0, 1), ball(2, 0, 2));
    const s2 = feedReducer(s1, ball(2, 0, 2));
    expect(s2).toBe(s1);
    expect(feedReducer(s1, ball(1, 0, 1))).toBe(s1);
  });

  it('merges REST history with live balls with no gaps or duplicates', () => {
    const s = run(ball(5, 0, 5), {
      type: 'history',
      balls: [ball(3, 0, 3), ball(4, 0, 4), ball(5, 0, 5), ball(6, 0, 6)],
    });
    expect(s.balls.map((b) => b.seq)).toEqual([5, 6]); // 3 and 4 are older than what we hold: ignored
    const fresh = run({ type: 'history', balls: [ball(2, 0, 2), ball(1, 0, 1), ball(2, 0, 2)] });
    expect(fresh.balls.map((b) => b.seq)).toEqual([1, 2]);
  });

  it('keeps at most MAX_BALLS', () => {
    const many = Array.from({ length: MAX_BALLS + 50 }, (_, i) => ball(i + 1, 0, 1));
    const s = run({ type: 'history', balls: many });
    expect(s.balls).toHaveLength(MAX_BALLS);
    expect(s.balls[0].seq).toBe(51);
  });

  it('starts fresh when the demo match loops (innings 1 after innings 2)', () => {
    const s = run(
      ball(1, 0, 1, 1),
      { type: 'over_result', innings: 1, over: 0, runs: 7, bucket: '6-10' },
      ball(2, 0, 1, 2),
      ball(3, 0, 1, 1),
    );
    expect(s.balls.map((b) => b.seq)).toEqual([3]);
    expect(s.overResults).toEqual([]);
    expect(s.matchLoop).toBe(1);
  });
});

describe('feedReducer: commentary', () => {
  it('attaches commentary to its ball', () => {
    const s = run(ball(1, 0, 1), { type: 'commentary', ballSeq: 1, text: 'Pushed to cover for one.' });
    expect(s.balls[0].commentary).toBe('Pushed to cover for one.');
  });

  it('holds commentary that arrives before its ball, then attaches it', () => {
    const s = run({ type: 'commentary', ballSeq: 2, text: 'Early line' }, ball(1, 0, 1), ball(2, 0, 2));
    expect(s.balls[1].commentary).toBe('Early line');
    expect(s.pendingCommentary).toEqual({});
  });
});

describe('feedReducer: chat, leaderboard, summaries', () => {
  const msg = (id: number): ChatMessageEvent => ({ type: 'chat', id, user: 'Asha', text: `m${id}`, at: '' });

  it('dedupes chat by id (the sender gets it from the POST and the socket) and sorts by id', () => {
    const s = run(msg(2), { type: 'chat_history', messages: [msg(1), msg(2)] }, msg(3), msg(3));
    expect(s.chat.map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it('replaces the leaderboard with the latest push', () => {
    const top = [{ userId: 'u', name: 'Asha', points: 10, rank: 1 }];
    expect(run({ type: 'leaderboard', top }).leaderboard).toEqual(top);
  });

  it('keeps one summary per innings, in innings order', () => {
    const s = run(
      { type: 'innings_summary', innings: 2, summary: 'b', highlights: [] },
      {
        type: 'summaries',
        summaries: [{ type: 'innings_summary', innings: 1, summary: 'a', highlights: [] }],
      },
      { type: 'innings_summary', innings: 2, summary: 'b2', highlights: [] },
    );
    expect(s.summaries.map((x) => [x.innings, x.summary])).toEqual([
      [1, 'a'],
      [2, 'b2'],
    ]);
  });
});

describe('oversOfCurrentInnings', () => {
  it('groups the latest innings by over, newest over first', () => {
    const groups = oversOfCurrentInnings([
      ball(1, 4, 6, 1),
      ball(2, 0, 1, 2),
      ball(3, 0, 2, 2),
      ball(4, 1, 1, 2),
    ]);
    expect(groups.map((g) => [g.over, g.balls.map((b) => b.seq)])).toEqual([
      [1, [4]],
      [0, [2, 3]],
    ]);
  });
});
