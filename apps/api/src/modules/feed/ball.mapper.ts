import type { BallMessage, ScoreSnapshot, WicketKind } from '@krikbuzz/shared';
import { isLegalDelivery } from '../../domain/scoreboard.js';
import type { Ball } from '../../generated/prisma/client.js';

/** Database row → the `ball` message of the WebSocket/REST contract. */
export function toBallMessage(b: Ball): BallMessage {
  return {
    type: 'ball',
    seq: b.seq,
    matchId: b.matchId,
    innings: b.innings,
    over: b.over,
    ballInOver: b.ballInOver,
    battingTeam: b.battingTeam,
    batter: b.batter,
    nonStriker: b.nonStriker,
    bowler: b.bowler,
    runs: b.runsBat,
    extras: b.extras,
    extraType: b.extraType,
    isLegal: isLegalDelivery(b.extraType),
    wicket: b.wicketKind ? { kind: b.wicketKind as WicketKind, playerOut: b.playerOut ?? '' } : null,
    commentary: b.commentary,
    score: b.scoreAfter as unknown as ScoreSnapshot,
    ts: b.createdAt.toISOString(),
  };
}
