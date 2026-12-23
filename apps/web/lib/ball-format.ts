import type { BallMessage } from '@krikbuzz/shared';

/** Display only: every number here comes from the ball the server sent; nothing is recomputed. */

export type BallTone = 'wicket' | 'six' | 'four' | 'extra' | 'dot' | 'runs';

export function ballTone(b: BallMessage): BallTone {
  if (b.wicket) return 'wicket';
  if (b.extraType === 'wide' || b.extraType === 'noball') return 'extra';
  if (!b.extraType && b.runs === 6) return 'six';
  if (!b.extraType && b.runs === 4) return 'four';
  if (b.runs + b.extras === 0) return 'dot';
  return 'runs';
}

/** Short scoreboard text for a ball chip: "4", "W", "1wd", "nb", "2lb", "•". */
export function ballLabel(b: BallMessage): string {
  if (b.wicket) return 'W';
  const total = b.runs + b.extras;
  switch (b.extraType) {
    case 'wide':
      return total > 1 ? `${total}wd` : 'wd';
    case 'noball':
      return total > 1 ? `${total}nb` : 'nb';
    case 'bye':
      return `${b.extras}b`;
    case 'legbye':
      return `${b.extras}lb`;
    default:
      return total === 0 ? '•' : String(total);
  }
}

/** "3.4": the over.ball position, the way commentators read it out. */
export function ballPosition(b: BallMessage): string {
  return `${b.over}.${b.ballInOver}`;
}

/** What happened, in words: used for screen readers and as the commentary fallback. */
export function ballOutcome(b: BallMessage): string {
  if (b.wicket) return `WICKET! ${b.wicket.playerOut} ${b.wicket.kind}`;
  const total = b.runs + b.extras;
  const ex: Record<string, string> = { wide: 'wide', noball: 'no ball', bye: 'bye', legbye: 'leg bye' };
  if (b.extraType) return `${ex[b.extraType]}, ${total} run${total === 1 ? '' : 's'}`;
  if (b.runs === 6) return 'SIX';
  if (b.runs === 4) return 'FOUR';
  if (b.runs === 0) return 'no run';
  return `${b.runs} run${b.runs === 1 ? '' : 's'}`;
}

export function ballAnnouncement(b: BallMessage): string {
  return `${ballPosition(b)}, ${b.bowler} to ${b.batter}: ${ballOutcome(b)}. ${b.battingTeam} ${b.score.runs} for ${b.score.wickets} after ${b.score.overs} overs.`;
}

export const toneClass: Record<BallTone, string> = {
  wicket: 'bg-leather text-white',
  six: 'bg-six text-ink',
  four: 'bg-four text-white',
  extra: 'border-2 border-dashed border-current bg-transparent',
  dot: 'bg-muted text-muted-foreground',
  runs: 'bg-card text-foreground ring-1 ring-border',
};
