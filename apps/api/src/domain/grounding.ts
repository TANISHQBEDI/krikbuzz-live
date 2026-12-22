/**
 * Output guard for anything an LLM writes about the match (PATTERNS A12): every number and every player it mentions
 * must come from the facts it was given. The model is never trusted; code checks.
 */

const NUMBER = /\d+(?:\.\d+)?/g;
/** Written-out numbers a model might use to sneak past a digit check. "one" is left out: it's mostly a pronoun. */
const WORDS: Record<string, number> = {
  zero: 0,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  hundred: 100,
  century: 100,
};

export function numbersIn(text: string): number[] {
  const digits = (text.match(NUMBER) ?? []).map(Number);
  const words = (text.toLowerCase().match(/[a-z]+/g) ?? []).flatMap((w) => (w in WORDS ? [WORDS[w]!] : []));
  return [...digits, ...words];
}

/** Every number anywhere in a JSON value: numeric fields, and numbers inside strings ("3.4" → 3.4, 3, 4). */
export function numbersOf(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (typeof value === 'string') return [...numbersIn(value), ...(value.match(/\d+/g) ?? []).map(Number)];
  if (Array.isArray(value)) return value.flatMap(numbersOf);
  if (value && typeof value === 'object') return Object.values(value).flatMap(numbersOf);
  return [];
}

function decimals(n: number): number {
  const s = String(n);
  const dot = s.indexOf('.');
  return dot === -1 ? 0 : s.length - dot - 1;
}

/** `n` is allowed if it equals a fact, or is a fact rounded to fewer (but at least 1) decimals: 133.33 → 133.3. */
function isAllowed(n: number, allowed: readonly number[]): boolean {
  const d = decimals(n);
  return allowed.some((a) => a === n || (d >= 1 && d < decimals(a) && Number(a.toFixed(d)) === n));
}

export interface GroundingInput {
  /** The facts given to the model (any JSON). */
  facts: unknown;
  /** Other text the answer may legitimately repeat numbers/names from, e.g. the question. */
  alsoAllowed?: string[];
  /** Every player name the model could know of (both squads), to catch players that aren't in the facts. */
  roster: readonly string[];
}

export type GroundingResult = { ok: true } | { ok: false; reason: string };

export function checkGrounded(
  text: string,
  { facts, alsoAllowed = [], roster }: GroundingInput,
): GroundingResult {
  const allowedNumbers = [...numbersOf(facts), ...alsoAllowed.flatMap(numbersIn)];
  const badNumber = numbersIn(text).find((n) => !isAllowed(n, allowedNumbers));
  if (badNumber !== undefined) return { ok: false, reason: `number ${badNumber} is not in the facts` };

  const factText = `${JSON.stringify(facts)} ${alsoAllowed.join(' ')}`.toLowerCase();
  const badName = playersMentioned(text, roster).find((name) => !factText.includes(name.toLowerCase()));
  if (badName) return { ok: false, reason: `player ${badName} is not in the facts` };
  return { ok: true };
}

/** Roster players named in the text, by full name ("L. Hartley") or surname ("Hartley"). */
export function playersMentioned(text: string, roster: readonly string[]): string[] {
  const lower = ` ${text.toLowerCase().replace(/[^\p{L}.\s]/gu, ' ')} `;
  return roster.filter((name) => {
    const surname = name.split(/\s+/).at(-1)!.toLowerCase();
    return lower.includes(` ${name.toLowerCase()} `) || new RegExp(`[\\s.]${escape(surname)}\\s`).test(lower);
  });
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
