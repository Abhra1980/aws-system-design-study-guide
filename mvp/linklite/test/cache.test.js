import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TtlLruCache } from '../src/cache.js';

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
}

test('stores and expires values by TTL', () => {
  const c = clock();
  const cache = new TtlLruCache({ now: c.now, jitterRatio: 0 });
  cache.set('a', 1, 1000);
  assert.equal(cache.get('a'), 1);
  c.advance(999);
  assert.equal(cache.get('a'), 1);
  c.advance(2);
  assert.equal(cache.get('a'), undefined);
});

test('applies TTL jitter within +/- ratio', () => {
  const low = new TtlLruCache({ jitterRatio: 0.1, random: () => 0 });
  const high = new TtlLruCache({ jitterRatio: 0.1, random: () => 0.999999 });
  assert.equal(low.jittered(1000), 900);
  assert.ok(high.jittered(1000) >= 1099 && high.jittered(1000) <= 1100);
  const any = new TtlLruCache({ jitterRatio: 0.2 });
  for (let i = 0; i < 200; i += 1) {
    const t = any.jittered(10_000);
    assert.ok(t >= 8000 && t <= 12_000);
  }
});

test('evicts the least recently used entry when full', () => {
  const cache = new TtlLruCache({ maxEntries: 2, jitterRatio: 0 });
  cache.set('a', 1);
  cache.set('b', 2);
  cache.get('a'); // a is now most recently used
  cache.set('c', 3); // evicts b
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
  assert.equal(cache.stats.evictions, 1);
});

test('getOrLoad coalesces concurrent misses into one load', async () => {
  const cache = new TtlLruCache();
  let loads = 0;
  const loader = async () => {
    loads += 1;
    await new Promise((r) => setTimeout(r, 10));
    return { long_url: 'https://example.com' };
  };
  const results = await Promise.all(Array.from({ length: 50 }, () => cache.getOrLoad('k', loader)));
  assert.equal(loads, 1);
  assert.ok(results.every((r) => r.long_url === 'https://example.com'));
  assert.equal(cache.stats.misses, 1);
  assert.equal(cache.stats.coalesced, 49);
  await cache.getOrLoad('k', loader);
  assert.equal(cache.stats.hits, 1);
});

test('caches "not found" briefly (negative caching)', async () => {
  const c = clock();
  const cache = new TtlLruCache({ now: c.now, negativeTtlMs: 1000, jitterRatio: 0 });
  let loads = 0;
  const loader = async () => {
    loads += 1;
    return null;
  };
  assert.equal(await cache.getOrLoad('missing', loader), null);
  assert.equal(await cache.getOrLoad('missing', loader), null);
  assert.equal(loads, 1);
  c.advance(1001);
  await cache.getOrLoad('missing', loader);
  assert.equal(loads, 2);
});

test('delete invalidates, and an in-flight load cannot re-cache stale data', async () => {
  const cache = new TtlLruCache();
  let release;
  const slow = () => new Promise((r) => (release = () => r('stale')));
  const pending = cache.getOrLoad('k', slow);
  await new Promise((r) => setImmediate(r));
  cache.delete('k'); // e.g. the link was disabled while we were loading
  release();
  assert.equal(await pending, 'stale');
  assert.equal(cache.get('k'), undefined, 'stale value must not be cached');
});

test('loader errors propagate and are not cached', async () => {
  const cache = new TtlLruCache();
  await assert.rejects(cache.getOrLoad('k', () => { throw new Error('boom'); }), /boom/);
  assert.equal(cache.inflight.size, 0);
  assert.equal(await cache.getOrLoad('k', async () => 'ok'), 'ok');
});
