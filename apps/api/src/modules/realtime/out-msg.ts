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

export interface Peeked {
  /** Set for a ball. */
  seq?: number;
  /** Set for a commentary line that arrived after its ball. */
  commentary?: { ballSeq: number; text: string };
}

/** Reads what the hub needs from a serialized message, parsing it once, without trusting its shape. */
export function peek(json: string): Peeked {
  try {
    const msg = JSON.parse(json) as { type?: string; seq?: unknown; ballSeq?: unknown; text?: unknown };
    if (msg.type === 'ball' && typeof msg.seq === 'number') return { seq: msg.seq };
    if (msg.type === 'commentary' && typeof msg.ballSeq === 'number' && typeof msg.text === 'string') {
      return { commentary: { ballSeq: msg.ballSeq, text: msg.text } };
    }
  } catch {
    // not JSON: forward as is
  }
  return {};
}

/** Reads `seq` from a serialized ball message without trusting other message types. */
export function seqOf(json: string): number | undefined {
  return peek(json).seq;
}
