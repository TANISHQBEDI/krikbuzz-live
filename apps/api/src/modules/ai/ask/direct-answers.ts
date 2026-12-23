import type { BattingLine, BowlingLine, FactSheet, InningsFacts } from '../../../domain/facts/fact-sheet.js';
import { playersMentioned } from '../../../domain/grounding.js';

/**
 * Fast path for "Ask the match" (PATTERNS A15): the common questions are answered by code, straight from the fact
 * sheet, with no LLM call. Code reads the right field, so the answer can't attach a real number to the wrong player
 * (the known limit of the number check, A12), it costs no quota, and it still works when the LLM is down or rate
 * limited. Anything it doesn't recognise returns null and goes to the LLM, which is guarded as before.
 *
 * Rules are tried in order; the first that matches answers. They are deliberately conservative: a question that
 * mentions the future, another match, a specific over or a qualifier the rule doesn't understand falls through.
 */

/** Anything speculative or outside this match, or too specific for these rules: let the LLM answer or refuse. */
const FALL_THROUGH =
  /\b(will|would|going to|gonna|predict|expect|should|could|might|career|season|average|last (match|game|year)|ipl|world cup|tomorrow|next|previous|why|compare|than|over \d|\d+(st|nd|rd|th) over|first over|last over|this over|partnership|if)\b/;

type Rule = (q: string, sheet: FactSheet, roster: readonly string[]) => string | null;

export function directAnswer(question: string, sheet: FactSheet, roster: readonly string[]): string | null {
  const q = normalize(question);
  if (!sheet.asOf || sheet.innings.length === 0) return null; // no ball yet: the LLM path refuses
  if (FALL_THROUGH.test(q)) return null;
  for (const rule of RULES) {
    const answer = rule(q, sheet, roster);
    if (answer) return answer;
  }
  return null;
}

const RULES: Rule[] = [
  // A named player comes first: "how many runs has Bhatia scored" is about Bhatia, not the score.
  (q, sheet, roster) => {
    const names = playersMentioned(q, roster);
    if (names.length !== 1) return null;
    const name = names[0]!;
    // Bowling words win ("runs has Nair conceded" is about his bowling); neither → unclear → LLM.
    const wantsBowling = /\b(wickets?|bowl(ing|ed|er)?|economy|figures|conceded|given away)\b/.test(q);
    const wantsBatting = /\b(runs?|scored?|score|batting|bat|strike rate|sixes|fours|balls faced|out)\b/.test(
      q,
    );
    if (!wantsBowling && !wantsBatting) return null;
    const inn = inningsAsked(q, sheet);
    if (wantsBowling) {
      const line = findLine(sheet, inn, (i) => i.bowling, name);
      return line ? bowlingSentence(line) : `${name} hasn't bowled in this match yet.`;
    }
    const line = findLine(sheet, inn, (i) => i.batting, name);
    return line ? battingSentence(line) : `${name} hasn't batted in this match yet.`;
  },

  (q, sheet) => {
    if (
      !/\b(top|highest|leading|best) ?(run ?)?scorer\b|\bmost runs\b|\btop score\b|\bhighest score\b/.test(q)
    )
      return null;
    const inn = inningsAsked(q, sheet);
    const leader = inn ? topBy(inn.batting ?? [], (l) => l.runs) : sheet.leaders?.topScorers;
    if (!leader) return 'Nobody has scored a run yet.';
    const runs = 'runs' in leader ? leader.runs : leader.value;
    return tied(leader.names, `the top scorer with ${runs} runs`, `the top scorers with ${runs} runs each`);
  },

  (q, sheet) => {
    if (!/\bbest bowl(er|ing)\b|\bmost wickets\b|\b(top|leading) wicket ?takers?\b|\bbest figures\b/.test(q))
      return null;
    const b = sheet.leaders?.bestBowling;
    if (!b) return 'No bowler has taken a wicket yet.';
    const figures = `${b.wickets}/${b.runs}`;
    return tied(b.names, `the best bowler with ${figures}`, `the best bowlers with ${figures} each`);
  },

  (q, sheet) => {
    const sixes = /\bmost (sixes|6s)\b/.test(q);
    const fours = /\bmost (fours|4s)\b/.test(q);
    if (!sixes && !fours) return null;
    const l = sixes ? sheet.leaders?.mostSixes : sheet.leaders?.mostFours;
    const what = sixes ? 'sixes' : 'fours';
    if (!l) return `Nobody has hit any ${what} yet.`;
    const n = 'sixes' in l ? l.sixes : l.fours;
    return tied(l.names, `hit the most ${what}: ${n}`, `hit the most ${what}: ${n} each`, true);
  },

  (q, sheet) => {
    if (
      !/\b(required|asking) (run )?rate\b|\brrr\b|\b(need|needed|needs|require|required) to win\b|\bhow many (runs )?(more )?(do|does|are) .*need/.test(
        q,
      )
    )
      return null;
    const inn = current(sheet);
    if (!inn.chase) return `${inn.battingTeam} are batting first, so there is no target yet.`;
    const c = inn.chase;
    if (inn.complete || c.runsNeeded <= 0) return null; // chase over: the result rule (or LLM) answers
    const rate = c.requiredRunRate === null ? '' : `, a required rate of ${c.requiredRunRate}`;
    return `${inn.battingTeam} need ${c.runsNeeded} runs from ${c.ballsLeft} balls${rate} (target ${c.target}).`;
  },

  (q, sheet) => {
    if (!/\b(current )?run ?rate\b|\bcrr\b/.test(q)) return null;
    const inn = inningsAsked(q, sheet) ?? current(sheet);
    if (!inn.score) return null;
    return `${inn.battingTeam}'s run rate is ${inn.score.runRate} (${inn.score.runs} runs in ${inn.score.overs} overs).`;
  },

  (q, sheet) => {
    if (!/\bwho won\b|\bresult\b/.test(q)) return null;
    if (sheet.result) return `${sheet.result}.`;
    return null; // still in progress: "who is winning" is an opinion → LLM refuses
  },

  (q, sheet) => {
    if (!/\bextras\b/.test(q)) return null;
    const inn = inningsAsked(q, sheet) ?? current(sheet);
    const e = inn.extras;
    if (!e) return null;
    return `${inn.bowlingTeam} have given away ${e.total} extras (${e.wides} wides, ${e.noBalls} no-balls, ${e.byes} byes, ${e.legByes} leg byes).`;
  },

  (q, sheet) => {
    if (!/\b(who is|who's|who are) (batting|at the crease|in)\b|\bat the crease\b/.test(q)) return null;
    const inn = current(sheet);
    if (inn.complete) return null;
    const notOut = (inn.batting ?? []).filter((l) => l.status === 'not out').map((l) => l.name);
    return notOut.length ? `${joinNames(notOut)} ${notOut.length === 1 ? 'is' : 'are'} at the crease.` : null;
  },

  (q, sheet) => {
    if (
      !/\bscore\b|\bhow many (runs|wickets)\b|\btotal\b|\bwickets (down|fallen|lost)\b|\bwhat'?s the situation\b/.test(
        q,
      )
    )
      return null;
    const inn = inningsAsked(q, sheet) ?? current(sheet);
    if (!inn.score) return null;
    const s = inn.score;
    const verb = inn.complete ? 'made' : 'are';
    let text = `${inn.battingTeam} ${verb} ${s.runs}/${s.wickets} in ${s.overs} overs`;
    if (!inn.complete && inn.chase && inn.chase.runsNeeded > 0)
      text += `, needing ${inn.chase.runsNeeded} more from ${inn.chase.ballsLeft} balls to reach ${inn.chase.target}`;
    return `${text}.`;
  },
];

function normalize(question: string): string {
  return question
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9.'\s/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function current(sheet: FactSheet): InningsFacts {
  return sheet.innings.find((i) => i.innings === sheet.asOf!.innings) ?? sheet.innings.at(-1)!;
}

/** "first innings" / "second innings" / a team's innings; undefined when the question doesn't say. */
function inningsAsked(q: string, sheet: FactSheet): InningsFacts | undefined {
  const n = /\b(first|1st) innings\b/.test(q) ? 1 : /\b(second|2nd) innings\b/.test(q) ? 2 : undefined;
  return n === undefined ? undefined : sheet.innings.find((i) => i.innings === n);
}

function findLine<T extends { name: string }>(
  sheet: FactSheet,
  inn: InningsFacts | undefined,
  pick: (i: InningsFacts) => T[] | undefined,
  name: string,
): T | undefined {
  const pool = inn ? [inn] : sheet.innings;
  return pool.flatMap((i) => pick(i) ?? []).find((l) => l.name === name);
}

function battingSentence(l: BattingLine): string {
  const status = l.status === 'not out' ? 'not out' : `out (${l.status})`;
  return `${l.name} has ${l.runs} runs off ${l.balls} balls (${l.fours} fours, ${l.sixes} sixes, strike rate ${l.strikeRate}), ${status}.`;
}

function bowlingSentence(l: BowlingLine): string {
  return `${l.name} has figures of ${l.wickets}/${l.runs} from ${l.overs} overs (economy ${l.economy}).`;
}

function topBy(
  lines: BattingLine[],
  value: (l: BattingLine) => number,
): { names: string[]; value: number } | null {
  const best = Math.max(0, ...lines.map(value));
  if (best === 0) return null;
  return { names: lines.filter((l) => value(l) === best).map((l) => l.name), value: best };
}

function tied(names: string[], one: string, many: string, verbFirst = false): string {
  if (verbFirst)
    return `${joinNames(names)} ${names.length === 1 ? 'has' : 'have'} ${names.length === 1 ? one : many}.`;
  return names.length === 1 ? `${names[0]} is ${one}.` : `${joinNames(names)} are ${many}.`;
}

function joinNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
