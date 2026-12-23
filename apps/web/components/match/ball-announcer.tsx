'use client';

import type { BallMessage } from '@krikbuzz/shared';
import { useState } from 'react';
import { ballAnnouncement } from '@/lib/ball-format';

/**
 * Screen-reader commentary: each new live ball is read out (politely; a wicket interrupts). Balls loaded as history
 * on open are not read, only the ones that land while the fan is here.
 */
export function BallAnnouncer({ lastBall, ready }: { lastBall: BallMessage | undefined; ready: boolean }) {
  // The last ball when the page finished loading: everything up to it is history and stays silent.
  const [baseline, setBaseline] = useState<number | null>(null);
  if (ready && lastBall && baseline === null) setBaseline(lastBall.seq);

  const ball = baseline !== null && lastBall && lastBall.seq > baseline ? lastBall : undefined;
  const text = ball ? ballAnnouncement(ball) : '';

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {ball && !ball.wicket ? text : ''}
      </div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {ball?.wicket ? text : ''}
      </div>
    </>
  );
}
