import { test } from 'node:test';
import assert from 'node:assert/strict';
import { permute, unpermute, SPACE, MULTIPLIER, INVERSE } from '../src/permutation.js';
import { encode } from '../src/base62.js';

test('SPACE is 62^7', () => {
  assert.equal(SPACE, 3_521_614_606_208n);
});

test('multiplier and its inverse multiply to 1 (mod 62^7)', () => {
  assert.equal((MULTIPLIER * INVERSE) % SPACE, 1n);
});

test('round-trips edge and random values', () => {
  const max = Number(SPACE) - 1;
  for (const id of [0, 1, 2, 999, 1000, 123_456_789, max - 1, max]) {
    const p = permute(id);
    assert.ok(p >= 0 && p <= max, `out of range for ${id}`);
    assert.equal(unpermute(p), id);
  }
  for (let i = 0; i < 2000; i += 1) {
    const id = Math.floor(Math.random() * Number(SPACE));
    assert.equal(unpermute(permute(id)), id);
  }
});

test('is one-to-one on a sample of 20,000 sequential IDs', () => {
  const seen = new Set();
  for (let id = 0; id < 20_000; id += 1) seen.add(permute(id));
  assert.equal(seen.size, 20_000);
});

test('sequential IDs do not produce sequential-looking codes', () => {
  const codes = [0, 1, 2, 3].map((id) => encode(permute(id), 7));
  assert.equal(new Set(codes).size, 4);
  for (let i = 1; i < codes.length; i += 1) assert.notEqual(Math.abs(permute(i) - permute(i - 1)), 1);
  codes.forEach((c) => assert.equal(c.length, 7));
});

test('rejects IDs outside the code space', () => {
  assert.throws(() => permute(-1), RangeError);
  assert.throws(() => permute(Number(SPACE)), RangeError);
});
