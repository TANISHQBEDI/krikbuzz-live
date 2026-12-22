/**
 * Unambiguous abuse in English and Hinglish (Indian cricket chat). Kept short on purpose: it's the fast, free first
 * filter; context-dependent abuse is the LLM's job. Terms are stored un-normalized; the moderator normalizes both sides.
 */
export const BLOCKLIST: readonly string[] = [
  // English profanity / slurs
  'fuck',
  'fucker',
  'motherfucker',
  'cunt',
  'bitch',
  'bastard',
  'asshole',
  'dickhead',
  'whore',
  'slut',
  'retard',
  'faggot',
  'nigger',
  'nigga',
  // Hinglish abuse
  'madarchod',
  'behenchod',
  'bhenchod',
  'chutiya',
  'chutiye',
  'bhosdike',
  'bhosdiwala',
  'gandu',
  'randi',
  'harami',
  'lauda',
  'lavda',
];
