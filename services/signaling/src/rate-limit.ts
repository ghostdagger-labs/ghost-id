export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterMs: number;
}

interface WindowEntry {
  count: number;
  resetAt: number;
}

/** Small in-memory fixed-window limiter. It intentionally carries no identity or message data. */
export class FixedWindowRateLimiter {
  readonly #entries = new Map<string, WindowEntry>();

  public constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000
  ) {}

  public consume(key: string, now = Date.now()): RateLimitResult {
    let entry = this.#entries.get(key);
    if (entry === undefined || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + this.windowMs };
      this.#entries.set(key, entry);
    }

    if (entry.count >= this.limit) {
      return { allowed: false, remaining: 0, retryAfterMs: Math.max(1, entry.resetAt - now) };
    }
    entry.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, this.limit - entry.count),
      retryAfterMs: 0
    };
  }

  public prune(now = Date.now()): void {
    for (const [key, entry] of this.#entries) {
      if (entry.resetAt <= now) this.#entries.delete(key);
    }
  }

  public clear(): void {
    this.#entries.clear();
  }
}
