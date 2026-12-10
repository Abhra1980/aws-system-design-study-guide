import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TokenBucketLimiter } from '../src/rateLimiter.js';

test('allows a burst up to capacity, then blocks with Retry-After', () => {
  let t = 0;
  const rl = TokenBucketLimiter.perMinute(3, { now: () => t });
  assert.equal(rl.take('u1').allowed, true);
  assert.equal(rl.take('u1').allowed, true);
  const third = rl.take('u1');
  assert.equal(third.allowed, true);
  assert.equal(third.remaining, 0);
  const fourth = rl.take('u1');
  assert.equal(fourth.allowed, false);
  assert.equal(fourth.limit, 3);
  assert.equal(fourth.retryAfterSeconds, 20); // 3 per minute = 1 token every 20 s
});

test('refills over time', () => {
  let t = 0;
  const rl = TokenBucketLimiter.perMinute(60, { now: () => t });
  for (let i = 0; i < 60; i += 1) rl.take('k');
  assert.equal(rl.take('k').allowed, false);
  t += 1000; // one token per second
  assert.equal(rl.take('k').allowed, true);
  assert.equal(rl.take('k').allowed, false);
  t += 60_000;
  const r = rl.take('k');
  assert.equal(r.allowed, true);
  assert.equal(r.remaining, 59);
});

test('keys are independent', () => {
  const rl = TokenBucketLimiter.perMinute(1, { now: () => 0 });
  assert.equal(rl.take('a').allowed, true);
  assert.equal(rl.take('a').allowed, false);
  assert.equal(rl.take('b').allowed, true);
});

test('bounds memory with maxKeys', () => {
  const rl = new TokenBucketLimiter({ capacity: 1, refillPerSecond: 1, maxKeys: 10 });
  for (let i = 0; i < 100; i += 1) rl.take(`k${i}`);
  assert.equal(rl.buckets.size, 10);
});
