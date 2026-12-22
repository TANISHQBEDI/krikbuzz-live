import { RecentBalls } from './recent-balls.js';

const ball = (seq: number) => ({ seq, json: `{"type":"ball","seq":${seq}}` });
const seqs = (r: ReturnType<RecentBalls['after']>) => r?.map((m) => m.seq) ?? null;

describe('RecentBalls', () => {
  it('serves balls after `since` when it reaches back far enough', () => {
    const r = new RecentBalls(10);
    for (let s = 5; s <= 12; s++) r.add(ball(s));
    expect(seqs(r.after(8, 100))).toEqual([9, 10, 11, 12]);
    expect(seqs(r.after(4, 100))).toEqual([5, 6, 7, 8, 9, 10, 11, 12]); // since + 1 === first
    expect(seqs(r.after(12, 100))).toEqual([]); // nothing newer
    expect(seqs(r.after(8, 2))).toEqual([9, 10]); // limit
  });

  it('returns null (ask the database) when it does not reach back far enough', () => {
    const r = new RecentBalls(10);
    for (let s = 5; s <= 8; s++) r.add(ball(s));
    expect(r.after(3, 100)).toBeNull();
    expect(new RecentBalls(10).after(0, 100)).toBeNull(); // empty
  });

  it('keeps only the newest `capacity` balls', () => {
    const r = new RecentBalls(3);
    for (let s = 1; s <= 6; s++) r.add(ball(s));
    expect(r.size).toBe(3);
    expect(r.after(2, 100)).toBeNull();
    expect(seqs(r.after(3, 100))).toEqual([4, 5, 6]);
  });

  it('resets on a gap so it can never serve a replay with a hole', () => {
    const r = new RecentBalls(10);
    [1, 2, 3, 5, 6].forEach((s) => r.add(ball(s)));
    expect(r.after(2, 100)).toBeNull();
    expect(seqs(r.after(4, 100))).toEqual([5, 6]);
  });

  it('ignores duplicates and old balls', () => {
    const r = new RecentBalls(10);
    [1, 2, 3, 2, 3, 1].forEach((s) => r.add(ball(s)));
    expect(seqs(r.after(0, 100))).toEqual([1, 2, 3]);
  });
});

describe('RecentBalls.setCommentary', () => {
  const ball = (seq: number) => ({ json: JSON.stringify({ type: 'ball', seq, commentary: null }), seq });

  it('folds late commentary into the stored ball; unknown seqs are ignored', () => {
    const r = new RecentBalls(3);
    for (const s of [1, 2, 3, 4]) r.add(ball(s)); // 1 evicted
    r.setCommentary(3, 'FOUR!');
    r.setCommentary(1, 'gone'); // evicted: ignored
    r.setCommentary(9, 'future'); // not seen: ignored
    expect(r.after(1, 10)!.map((m) => JSON.parse(m.json).commentary)).toEqual([null, 'FOUR!', null]);
  });
});
