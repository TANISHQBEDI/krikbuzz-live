import type { BallFacts } from './ball-facts.js';
import { factsKey } from './ball-facts.js';

const pick = (f: BallFacts, options: readonly string[]) =>
  options[parseInt(factsKey(f).slice(0, 8), 16) % options.length]!;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Deterministic commentary from the ball's facts: always available, instant, and grounded by construction.
 * The fallback whenever the LLM is slow, over budget, down, or writes something that fails the guard.
 */
export function templateCommentary(f: BallFacts): string {
  const who = `${f.bowler} to ${f.batter}`;
  if (f.wicket) {
    if (f.wicket.kind === 'run out')
      return `${who}, OUT! ${f.wicket.playerOut} is run out. ${f.battingTeam} ${f.scoreAfter}.`;
    return `${who}, OUT! ${capitalize(f.wicket.kind)}. ${f.wicket.playerOut} has to go. ${f.battingTeam} ${f.scoreAfter}.`;
  }
  switch (f.extraType) {
    case 'wide':
      return `${who}, wide. ${plural(f.extras, 'extra')}.`;
    case 'noball':
      return f.runsOffBat > 0
        ? `No-ball from ${f.bowler}, and ${f.batter} takes ${plural(f.runsOffBat, 'run')} off it.`
        : `No-ball from ${f.bowler}. Free hit coming.`;
    case 'bye':
      return `${who}, beats everyone. ${plural(f.extras, 'bye')}.`;
    case 'legbye':
      return `${who}, off the pad. ${plural(f.extras, 'leg bye')}.`;
  }
  switch (f.runsOffBat) {
    case 0:
      return `${who}, ${pick(f, ['no run.', 'dot ball, well bowled.', 'defended solidly.', 'beaten outside off!'])}`;
    case 4:
      return `${who}, FOUR! ${pick(f, ['Cracking shot.', 'Races away to the rope.', 'Pierces the gap.'])}`;
    case 6:
      return `${who}, SIX! ${pick(f, ['Into the stands!', 'That is huge!', 'Clean as you like.'])}`;
    default:
      return `${who}, ${plural(f.runsOffBat, 'run')}.`;
  }
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
