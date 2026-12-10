// Base62 turns a number into a short string using 0-9, a-z and A-Z.
// 62^7 = 3,521,614,606,208 so seven characters give us ~3.5 trillion codes.
export const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const BASE = 62;

const INDEX = new Map([...ALPHABET].map((ch, i) => [ch, i]));

/**
 * Encode a non-negative integer (number or bigint) as Base62.
 * @param {number|bigint} value
 * @param {number} [minLength=0] left-pad with "0" up to this length
 */
export function encode(value, minLength = 0) {
  let n = typeof value === 'bigint' ? value : BigInt(value);
  if (n < 0n) throw new RangeError('Base62 can only encode non-negative integers');
  let out = '';
  do {
    out = ALPHABET[Number(n % 62n)] + out;
    n /= 62n;
  } while (n > 0n);
  return out.padStart(minLength, ALPHABET[0]);
}

/**
 * Decode a Base62 string back to a number.
 * @param {string} text
 * @returns {number}
 */
export function decode(text) {
  if (typeof text !== 'string' || text.length === 0) throw new TypeError('Expected a non-empty string');
  let n = 0n;
  for (const ch of text) {
    const digit = INDEX.get(ch);
    if (digit === undefined) throw new RangeError(`Invalid Base62 character "${ch}"`);
    n = n * 62n + BigInt(digit);
  }
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Decoded value exceeds the safe integer range');
  return Number(n);
}
