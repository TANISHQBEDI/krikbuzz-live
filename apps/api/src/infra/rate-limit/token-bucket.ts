/**
 * In-process token bucket (PATTERNS A11): `capacity` tokens, refilled continuously at `perMinute`, plus an optional
 * cap per UTC day (free LLM tiers count requests per day: OpenRouter's is 50/day without credits).
 * Used where there is exactly one caller process (the Worker's commentary), so no Redis is needed.
 */
export class TokenBucket {
  private tokens: number;
  private last: number;
  private pausedUntil = 0;
  private day = '';
  private takenToday = 0;

  constructor(
    private readonly capacity: number,
    private readonly perMinute: number,
    private readonly now: () => number = Date.now,
    /** 0 = no daily cap. */
    private readonly perDay = 0,
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  tryTake(): boolean {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((t - this.last) * this.perMinute) / 60_000);
    this.last = t;
    const day = new Date(t).toISOString().slice(0, 10);
    if (day !== this.day) {
      this.day = day;
      this.takenToday = 0;
    }
    if (t < this.pausedUntil || this.tokens < 1) return false;
    if (this.perDay > 0 && this.takenToday >= this.perDay) return false;
    this.tokens -= 1;
    this.takenToday += 1;
    return true;
  }

  /** The provider said "slow down": take nothing for a while, whatever the bucket holds. */
  pauseFor(ms: number): void {
    this.pausedUntil = Math.max(this.pausedUntil, this.now() + ms);
  }
}
