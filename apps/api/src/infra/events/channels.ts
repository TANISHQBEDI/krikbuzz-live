/** Redis pub/sub channel names, in one place. */
export const matchChannel = (matchId: string) => `match:${matchId}`;
export const MATCH_CHANNEL_PATTERN = 'match:*';
/** Admin commands from the API to the Worker's simulator (PATTERNS A13). */
export const SIM_COMMANDS_CHANNEL = 'sim:commands';
