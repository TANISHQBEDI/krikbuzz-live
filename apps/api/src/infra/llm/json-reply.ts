/**
 * Pulls the first JSON object out of a model reply. Not every provider/model honours JSON mode: some wrap the object
 * in ``` fences or add a sentence around it. Returns null when there is no parsable object.
 */
export function parseJsonObject(raw: string): unknown {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}
