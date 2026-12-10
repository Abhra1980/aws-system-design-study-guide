import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, ALPHABET } from '../src/base62.js';

test('alphabet is 0-9, a-z, A-Z (62 characters)', () => {
  assert.equal(ALPHABET.length, 62);
  assert.equal(new Set(ALPHABET).size, 62);
});

test('encodes known values', () => {
  assert.equal(encode(0), '0');
  assert.equal(encode(9), '9');
  assert.equal(encode(10), 'a');
  assert.equal(encode(61), 'Z');
  assert.equal(encode(62), '10');
  assert.equal(encode(62 ** 7 - 1), 'ZZZZZZZ');
  assert.equal(encode(125n), '21');
});

test('pads to a minimum length', () => {
  assert.equal(encode(0, 7), '0000000');
  assert.equal(encode(61, 7), '000000Z');
});

test('round-trips random values', () => {
  for (let i = 0; i < 1000; i += 1) {
    const n = Math.floor(Math.random() * 62 ** 7);
    assert.equal(decode(encode(n)), n);
    assert.equal(decode(encode(n, 7)), n);
  }
});

test('rejects invalid input', () => {
  assert.throws(() => encode(-1), RangeError);
  assert.throws(() => decode('abc!'), RangeError);
  assert.throws(() => decode(''), TypeError);
});
