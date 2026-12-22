import { checkGrounded, type GroundingResult } from '../grounding.js';
import type { BallFacts } from './ball-facts.js';

export const COMMENTARY_MAX_CHARS = 160;

const WICKET_CLAIM = /\b(wicket|caught|lbw|stumped|dismissed|clean bowled|run out|bowled him)\b/i;
const OUT_CLAIM = /\bOUT\b/; // upper-case "OUT!" is the wicket call; "out of the park" is not

/**
 * Accepts an LLM commentary line only if it is one short line, uses only numbers and players from this ball's facts,
 * and claims no event that didn't happen (a SIX on a single, a wicket on a dot ball...).
 */
export function checkCommentary(text: string, facts: BallFacts, roster: readonly string[]): GroundingResult {
  if (!text || text.length > COMMENTARY_MAX_CHARS) return { ok: false, reason: 'empty or too long' };
  if (/[\r\n]/.test(text)) return { ok: false, reason: 'more than one line' };

  const claimsWicket = WICKET_CLAIM.test(text) || OUT_CLAIM.test(text);
  if (claimsWicket !== (facts.wicket !== null))
    return { ok: false, reason: 'wicket claim does not match the ball' };
  if (/\bsix(es)?\b|\bmaximum\b/i.test(text) && facts.runsOffBat !== 6)
    return { ok: false, reason: 'claims a six' };
  if (/\bfour\b/i.test(text) && facts.runsOffBat !== 4) return { ok: false, reason: 'claims a four' };
  if (/\bboundary\b/i.test(text) && facts.runsOffBat !== 4 && facts.runsOffBat !== 6) {
    return { ok: false, reason: 'claims a boundary' };
  }
  return checkGrounded(text, { facts, roster });
}
