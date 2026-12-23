import type { BallMessage } from '@krikbuzz/shared';
import { cn } from '@/lib/utils';
import { ballLabel, ballOutcome, ballTone, toneClass } from '@/lib/ball-format';

/** One delivery as a round chip, coloured by outcome: blue four, gold six, red wicket, dashed extra. */
export function BallChip({
  ball,
  size = 'md',
  onBoard = false,
  animate = false,
}: {
  ball: BallMessage;
  size?: 'sm' | 'md';
  /** On the dark scoreboard, plain runs and dots need light-on-dark colours. */
  onBoard?: boolean;
  animate?: boolean;
}) {
  const tone = ballTone(ball);
  return (
    <span
      title={ballOutcome(ball)}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-board font-bold tabular leading-none',
        size === 'md' ? 'size-9 text-base' : 'size-7 text-sm',
        toneClass[tone],
        onBoard && tone === 'runs' && 'bg-white/12 text-board-text ring-white/25',
        onBoard && tone === 'dot' && 'bg-white/6 text-board-muted',
        onBoard && tone === 'extra' && 'text-board-text',
        tone === 'extra' && !onBoard && 'text-muted-foreground',
        animate && 'animate-ball-land',
      )}
    >
      {ballLabel(ball)}
    </span>
  );
}
