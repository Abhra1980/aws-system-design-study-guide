// Central configuration. Every value can be set with an environment variable,
// and tests can pass overrides directly.
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function int(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) throw new Error(`Expected an integer but got "${value}"`);
  return n;
}

function list(value) {
  if (!value) return [];
  return String(value)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Build the runtime configuration.
 * @param {Record<string, string|undefined>} env  usually process.env
 * @param {object} overrides  values that win over env (used by tests)
 */
export function loadConfig(env = process.env, overrides = {}) {
  const port = int(env.PORT, 3000);
  const storage = (env.STORAGE || 'file').toLowerCase();
  if (!['file', 'memory', 'dynamodb'].includes(storage)) {
    throw new Error(`STORAGE must be file, memory or dynamodb (got "${storage}")`);
  }

  const config = {
    port,
    // Empty BASE_URL means "derive it from the incoming request" (handy on Lambda).
    baseUrl: (env.BASE_URL ?? `http://localhost:${port}`).replace(/\/+$/, ''),
    storage,
    dataDir: env.DATA_DIR ? path.resolve(env.DATA_DIR) : path.join(PROJECT_ROOT, 'data'),
    idBlockSize: int(env.ID_BLOCK_SIZE, 1000),
    cacheTtlS: int(env.CACHE_TTL_S, 3600),
    negativeCacheTtlS: int(env.NEGATIVE_CACHE_TTL_S, 30),
    cacheMaxEntries: int(env.CACHE_MAX_ENTRIES, 10_000),
    rateLimitPerMin: int(env.RATE_LIMIT_PER_MIN, 60),
    clickFlushMs: int(env.CLICK_FLUSH_MS, 1000),
    clickQueueUrl: env.CLICK_QUEUE_URL || '',
    blocklist: list(env.BLOCKLIST),
    logRequests: (env.LOG_REQUESTS ?? 'true') !== 'false',
    awsRegion: env.AWS_REGION || 'ap-south-1',
    tables: {
      links: env.LINKS_TABLE || 'linklite-dev-links',
      idRanges: env.ID_RANGES_TABLE || 'linklite-dev-id-ranges',
      stats: env.STATS_TABLE || 'linklite-dev-link-daily-stats',
    },
    publicDir: path.join(PROJECT_ROOT, 'public'),
  };

  return { ...config, ...overrides, tables: { ...config.tables, ...(overrides.tables || {}) } };
}
