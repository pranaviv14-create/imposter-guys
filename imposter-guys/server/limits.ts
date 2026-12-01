/** Fixed-window counters per key (an IP address), cleaned up as windows expire. */
export class WindowCounter {
  private hits = new Map<string, { n: number; until: number }>();
  constructor(private max: number, private windowMs: number) {}

  /** Counts one hit; returns false when the key is over its limit for the current window. */
  take(key: string, now = Date.now()): boolean {
    const h = this.hits.get(key);
    if (!h || h.until <= now) { this.hits.set(key, { n: 1, until: now + this.windowMs }); return this.max > 0; }
    h.n++;
    return h.n <= this.max;
  }

  /** True when the key has already used its whole allowance (without counting a hit). */
  exhausted(key: string, now = Date.now()): boolean {
    const h = this.hits.get(key);
    return !!h && h.until > now && h.n >= this.max;
  }

  sweep(now = Date.now()) { for (const [k, h] of this.hits) if (h.until <= now) this.hits.delete(k); }
}

/** Per-socket token bucket: `rate` messages per second sustained, up to `burst` at once. */
export class TokenBucket {
  private tokens: number;
  private last = Date.now();
  constructor(private rate: number, private burst: number) { this.tokens = burst; }
  take(now = Date.now()): boolean {
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.rate);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens--;
    return true;
  }
}

/** Live connection counts per key. */
export class Gauge {
  private n = new Map<string, number>();
  get(key: string) { return this.n.get(key) ?? 0; }
  inc(key: string) { this.n.set(key, this.get(key) + 1); }
  dec(key: string) { const v = this.get(key) - 1; if (v > 0) this.n.set(key, v); else this.n.delete(key); }
}
