/** A message ready to send: the serialized JSON, plus `seq` when it's a ball (used for order and dedupe). */
export interface OutMsg {
  json: string;
  seq?: number;
}

/** Where a connection fetches balls it hasn't seen (memory first, then the database). */
export interface BallSource {
  /** Balls with seq > `since`, ascending, at most `limit`. */
  ballsAfter(matchId: string, since: number, limit: number): Promise<OutMsg[]>;
  /** Highest seq stored for the match, or 0. */
  headSeq(matchId: string): Promise<number>;
}

/** Reads `seq` from a serialized ball message without trusting other message types. */
export function seqOf(json: string): number | undefined {
  try {
    const msg = JSON.parse(json) as { type?: string; seq?: unknown };
    return msg.type === 'ball' && typeof msg.seq === 'number' ? msg.seq : undefined;
  } catch {
    return undefined;
  }
}
