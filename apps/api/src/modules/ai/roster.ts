import { DEMO_TEAMS } from '../../domain/simulator/squads.js';

/**
 * Every player the AI could name. The grounding guard rejects output that names one who isn't in the facts.
 * One demo match today; with real fixtures this would come from the match's squads.
 */
export const ROSTER: readonly string[] = DEMO_TEAMS.flatMap((t) => t.players);
