// Sequential IDs (1, 2, 3, ...) would give guessable short codes like 0000001,
// 0000002. To hide the order we shuffle every ID with a reversible formula:
//
//     code_number = (A * id + B) mod 62^7
//
// Because A shares no factor with 62^7 (62 = 2 * 31, A is odd and not a
// multiple of 31) this is a one-to-one mapping - two different IDs can never
// produce the same code, and we can always undo it with A's modular inverse.
// Note: this is obfuscation, not encryption. It stops casual enumeration only.

export const SPACE = 62n ** 7n; // 3,521,614,606,208 possible 7-character codes
export const MULTIPLIER = 2176477521915n; // ~ SPACE / golden ratio, coprime with SPACE
export const OFFSET = 1311768467294n; // any value in [0, SPACE)

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function modInverse(a, m) {
  // Extended Euclidean algorithm.
  let [oldR, r] = [a % m, m];
  let [oldS, s] = [1n, 0n];
  while (r !== 0n) {
    const q = oldR / r;
    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
  }
  if (oldR !== 1n) throw new Error('Multiplier is not invertible');
  return ((oldS % m) + m) % m;
}

if (gcd(MULTIPLIER, SPACE) !== 1n) throw new Error('MULTIPLIER must be coprime with SPACE');
export const INVERSE = modInverse(MULTIPLIER, SPACE);

function toBig(value) {
  const n = typeof value === 'bigint' ? value : BigInt(value);
  if (n < 0n || n >= SPACE) throw new RangeError(`ID ${value} is outside [0, 62^7)`);
  return n;
}

/** Scramble a sequential ID into a code number. */
export function permute(id) {
  return Number((MULTIPLIER * toBig(id) + OFFSET) % SPACE);
}

/** Undo permute(): recover the original sequential ID. */
export function unpermute(codeNumber) {
  const n = toBig(codeNumber);
  return Number((((n - OFFSET) % SPACE + SPACE) % SPACE * INVERSE) % SPACE);
}
