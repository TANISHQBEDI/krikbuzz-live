const LEET: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
};

/**
 * Canonical form for matching abuse that tries to dodge a filter:
 * case, leetspeak (f4ck → fack), accents, and stretched letters (fuuuuck → fuck).
 */
export function normalizeForMatching(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[013457@$!]/g, (c) => LEET[c] ?? c)
    .replace(/(\p{L})\1+/gu, '$1');
}

/**
 * Words after normalization. Runs of single letters are also joined into a word, so spaced-out abuse
 * ("f.u.c.k", "f u c k") is matched as a whole word instead of by risky substring search.
 */
export function wordsOf(text: string): string[] {
  const tokens = normalizeForMatching(text)
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  const joined: string[] = [];
  let run = '';
  for (const t of [...tokens, '']) {
    if (t.length === 1) {
      run += t;
      continue;
    }
    if (run.length > 1) joined.push(run);
    run = '';
  }
  return [...tokens, ...joined];
}

/** All letters run together: catches "f.u.c.k" and "f u c k". Only used for longer terms (see BlocklistModerator). */
export function compactOf(text: string): string {
  return normalizeForMatching(text).replace(/[^\p{L}]+/gu, '');
}
