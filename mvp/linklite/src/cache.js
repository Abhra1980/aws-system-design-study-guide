// In-memory TTL + LRU cache with the same behaviour we expect from the
// production cache layer (ElastiCache for Redis):
//  - entries expire after a TTL, with +/- jitter so many keys don't expire together
//  - least-recently-used entries are evicted when the cache is full
//  - cache-aside helper (getOrLoad) with request coalescing: if 100 requests
//    miss the same key at the same moment, only ONE database read happens
//  - negative caching: "this code does not exist" is remembered briefly too,
//    which protects the database from floods of random/unknown codes

const NEGATIVE = Symbol('negative-cache-entry');

export class TtlLruCache {
  /**
   * @param {object} [opts]
   * @param {number} [opts.maxEntries=10000]
   * @param {number} [opts.defaultTtlMs=3600000]
   * @param {number} [opts.negativeTtlMs=30000]
   * @param {number} [opts.jitterRatio=0.1]  0.1 = TTL varies by +/-10 %
   * @param {() => number} [opts.now]
   * @param {() => number} [opts.random]
   */
  constructor({
    maxEntries = 10_000,
    defaultTtlMs = 3_600_000,
    negativeTtlMs = 30_000,
    jitterRatio = 0.1,
    now = Date.now,
    random = Math.random,
  } = {}) {
    this.maxEntries = maxEntries;
    this.defaultTtlMs = defaultTtlMs;
    this.negativeTtlMs = negativeTtlMs;
    this.jitterRatio = jitterRatio;
    this.now = now;
    this.random = random;
    this.map = new Map(); // key -> { value, expiresAt }; Map keeps insertion order = LRU order
    this.inflight = new Map(); // key -> Promise (request coalescing)
    this.versions = new Map(); // key -> number, bumped on delete so in-flight loads can't re-cache stale data
    this.stats = { hits: 0, misses: 0, coalesced: 0, evictions: 0 };
  }

  /** TTL with random jitter applied. */
  jittered(ttlMs) {
    const spread = ttlMs * this.jitterRatio;
    return Math.max(1, Math.round(ttlMs - spread + this.random() * 2 * spread));
  }

  #read(key) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.map.delete(key);
      return undefined;
    }
    // Refresh LRU position.
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  /** Returns the cached value, or undefined on a miss. A cached "not found" returns null. */
  get(key) {
    const entry = this.#read(key);
    if (!entry) return undefined;
    return entry.value === NEGATIVE ? null : entry.value;
  }

  has(key) {
    return this.#read(key) !== undefined;
  }

  set(key, value, ttlMs = this.defaultTtlMs) {
    this.map.delete(key);
    this.map.set(key, { value, expiresAt: this.now() + this.jittered(ttlMs) });
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
      this.stats.evictions += 1;
    }
  }

  delete(key) {
    this.map.delete(key);
    this.inflight.delete(key);
    this.versions.set(key, (this.versions.get(key) || 0) + 1);
    if (this.versions.size > this.maxEntries) this.versions.delete(this.versions.keys().next().value);
  }

  clear() {
    this.map.clear();
  }

  get size() {
    return this.map.size;
  }

  /**
   * Cache-aside read: check the cache, otherwise load from the source of truth
   * and remember the answer. A loader result of null/undefined is cached as a
   * short-lived negative entry.
   * @template T
   * @param {string} key
   * @param {() => Promise<T|null>} loader
   * @returns {Promise<T|null>}
   */
  async getOrLoad(key, loader, ttlMs = this.defaultTtlMs) {
    const entry = this.#read(key);
    if (entry) {
      this.stats.hits += 1;
      return entry.value === NEGATIVE ? null : entry.value;
    }
    const pending = this.inflight.get(key);
    if (pending) {
      this.stats.coalesced += 1;
      return pending;
    }
    this.stats.misses += 1;
    const version = this.versions.get(key) || 0;
    // The loader always runs on a later tick, so `promise` is registered in
    // `inflight` before the loader can settle (even if it throws synchronously).
    const promise = (async () => {
      try {
        const value = await Promise.resolve().then(loader);
        const stillValid = (this.versions.get(key) || 0) === version;
        if (value === null || value === undefined) {
          if (stillValid) this.set(key, NEGATIVE, this.negativeTtlMs);
          return null;
        }
        if (stillValid) this.set(key, value, ttlMs);
        return value;
      } finally {
        if (this.inflight.get(key) === promise) this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, promise);
    return promise;
  }
}
