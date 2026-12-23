import { checkGrounded, type GroundingResult } from '../grounding.js';
import type { BallFacts } from './ball-facts.js';

export const COMMENTARY_MAX_CHARS = 160;

const WICKET_CLAIM =
  /\b(wickets?|caught|catch(es)?|lbw|stumped|dismissed|clean bowled|run out|bowled him|castled|holes out|departs|walks back|has to go)\b/i;
const OUT_CLAIM = /\bOUT\b/; // upper-case "OUT!" is the wicket call; "out of the park" is not
/** "no wicket", "without a boundary", "not a six": a denial is not a claim, so it is removed before the event checks. */
const DENIAL =
  /\b(no|without(?: an?| any)?|not an?|nor an?)\s+(wickets?|catch(?:es)?|dismissal|six(?:es)?|fours?|boundar(?:y|ies))\b/gi;

/**
 * Accepts an LLM commentary line only if it is one short line, uses only numbers and players from this ball's facts,
 * claims no event that didn't happen (a SIX on a single, a catch on a six...) and doesn't leave out the one that did
 * (a six, a four or a wicket must be called).
 */
export function checkCommentary(text: string, facts: BallFacts, roster: readonly string[]): GroundingResult {
  if (!text || text.length > COMMENTARY_MAX_CHARS) return { ok: false, reason: 'empty or too long' };
  if (/[\r\n]/.test(text)) return { ok: false, reason: 'more than one line' };

  const claims = text.replace(DENIAL, ' ');
  const claimsWicket = WICKET_CLAIM.test(claims) || OUT_CLAIM.test(claims);
  if (claimsWicket !== (facts.wicket !== null))
    return { ok: false, reason: 'wicket claim does not match the ball' };

  const saysSix = /\bsix(es)?\b|\bmaximum\b/i.test(claims);
  const saysFour = /\bfour\b/i.test(claims);
  const saysBoundary = /\bboundary\b/i.test(claims);
  if (saysSix !== (facts.runsOffBat === 6)) return { ok: false, reason: 'six claim does not match the ball' };
  if (saysFour && facts.runsOffBat !== 4) return { ok: false, reason: 'claims a four' };
  if (facts.runsOffBat === 4 && !saysFour && !saysBoundary) return { ok: false, reason: 'misses the four' };
  if (saysBoundary && facts.runsOffBat !== 4 && facts.runsOffBat !== 6)
    return { ok: false, reason: 'claims a boundary' };
  return checkGrounded(text, { facts, roster });
}
