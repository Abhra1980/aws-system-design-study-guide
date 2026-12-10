// Token-bucket rate limiter.
// Picture a bucket that holds `capacity` tokens and refills at a steady rate.
// Every request takes a token; an empty bucket means "slow down" (HTTP 429).
// Short bursts are fine (the bucket starts full), sustained floods are not.
// In production the same idea runs at the edge (WAF rate-based rules and API
// Gateway throttling); this in-process version protects a single instance.

export class TokenBucketLimiter {
  /**
   * @param {object} opts
   * @param {number} opts.capacity        max tokens (= burst size)
   * @param {number} opts.refillPerSecond tokens added per second
   * @param {number} [opts.maxKeys=50000] memory guard for the bucket map
   * @param {() => number} [opts.now]
   */
  constructor({ capacity, refillPerSecond, maxKeys = 50_000, now = Date.now }) {
    if (!(capacity > 0) || !(refillPerSecond > 0)) throw new RangeError('capacity and refillPerSecond must be > 0');
    this.capacity = capacity;
    this.refillPerSecond = refillPerSecond;
    this.maxKeys = maxKeys;
    this.now = now;
    this.buckets = new Map();
  }

  /** Convenience: "N requests per minute". */
  static perMinute(limit, opts = {}) {
    return new TokenBucketLimiter({ capacity: limit, refillPerSecond: limit / 60, ...opts });
  }

  #bucket(key) {
    const now = this.now();
    let b = this.buckets.get(key);
    if (!b) {
      b = { tokens: this.capacity, updatedAt: now };
    } else {
      const elapsedS = Math.max(0, now - b.updatedAt) / 1000;
      b.tokens = Math.min(this.capacity, b.tokens + elapsedS * this.refillPerSecond);
      b.updatedAt = now;
      this.buckets.delete(key); // keep most-recently-used at the end
    }
    this.buckets.set(key, b);
    if (this.buckets.size > this.maxKeys) this.buckets.delete(this.buckets.keys().next().value);
    return b;
  }

  /**
   * Try to take `cost` tokens for `key`.
   * @returns {{allowed: boolean, limit: number, remaining: number, resetSeconds: number, retryAfterSeconds: number}}
   */
  take(key, cost = 1) {
    const b = this.#bucket(String(key));
    const allowed = b.tokens >= cost;
    if (allowed) b.tokens -= cost;
    const missing = this.capacity - b.tokens;
    return {
      allowed,
      limit: this.capacity,
      remaining: Math.max(0, Math.floor(b.tokens)),
      resetSeconds: Math.ceil(missing / this.refillPerSecond),
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((cost - b.tokens) / this.refillPerSecond)),
    };
  }
}
