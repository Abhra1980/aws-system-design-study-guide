// Business rules for LinkLite. HTTP-agnostic: the same service runs behind the
// local node:http server and behind API Gateway + Lambda.
import { AppError } from './errors.js';
import { encode } from './base62.js';
import { permute } from './permutation.js';
import { validateLongUrl } from './urlValidator.js';
import { clickEvent } from './clickQueue.js';

export const CODE_LENGTH = 7;
export const ALIAS_PATTERN = /^[A-Za-z0-9_-]{4,30}$/;
export const CODE_PATTERN = /^[A-Za-z0-9_-]{4,30}$/;
export const RESERVED_ALIASES = new Set([
  'v1', 'api', 'app', 'healthz', 'admin', 'login', 'logout', 'signup', 'static',
  'assets', 'public', 'index', 'stats', 'links', 'help', 'about', 'favicon',
]);

const MAX_GENERATE_ATTEMPTS = 5;
const DAY_MS = 86_400_000;
const MAX_EXPIRY_MS = 10 * 365 * DAY_MS;
const MAX_STATS_DAYS = 366;
const DEFAULT_STATS_DAYS = 30;

const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (date, n) => isoDate(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS);

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function parseRedirectType(value) {
  if (value === undefined || value === null || value === '') return 302;
  const n = Number(value);
  if (n === 301 || n === 302) return n;
  throw new AppError(400, 'INVALID_REDIRECT_TYPE', 'redirect_type must be 301 or 302');
}

function parseExpiry(value, now) {
  if (value === undefined || value === null || value === '') return null;
  let ms;
  if (typeof value === 'number') ms = value * 1000; // epoch seconds
  else if (typeof value === 'string') ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new AppError(400, 'INVALID_EXPIRY', 'expires_at must be an ISO-8601 date-time or epoch seconds');
  if (ms <= now) throw new AppError(400, 'INVALID_EXPIRY', 'expires_at must be in the future');
  if (ms - now > MAX_EXPIRY_MS) throw new AppError(400, 'INVALID_EXPIRY', 'expires_at can be at most 10 years ahead');
  return Math.floor(ms / 1000); // stored as epoch seconds = DynamoDB TTL format
}

function validateAlias(alias) {
  if (typeof alias !== 'string' || !ALIAS_PATTERN.test(alias)) {
    throw new AppError(400, 'INVALID_ALIAS', 'custom_alias must be 4-30 characters: letters, digits, "_" or "-"');
  }
  if (RESERVED_ALIASES.has(alias.toLowerCase())) {
    throw new AppError(400, 'ALIAS_RESERVED', `"${alias}" is a reserved word and cannot be used as an alias`);
  }
  return alias;
}

function validDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const ms = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(ms) && isoDate(ms) === text; // rejects 2026-02-30 etc.
}

function parseLimit(value) {
  if (value === undefined || value === null || value === '') return 20;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 100) throw new AppError(400, 'INVALID_LIMIT', 'limit must be an integer between 1 and 100');
  return n;
}

function topN(map, n = 10) {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([key, clicks]) => ({ key, clicks }));
}

export class LinkService {
  /**
   * @param {object} deps
   * @param {object} deps.repo       repository (memory | file | dynamodb)
   * @param {object} deps.allocator  IdAllocator
   * @param {object} deps.cache      TtlLruCache (stand-in for ElastiCache)
   * @param {object} deps.clicks     ClickQueue or SqsClickPublisher
   * @param {object} deps.config
   * @param {() => number} [deps.now]
   */
  constructor({ repo, allocator, cache, clicks, config, now = Date.now }) {
    Object.assign(this, { repo, allocator, cache, clicks, config, now });
  }

  isExpired(link) {
    return typeof link.expires_at === 'number' && link.expires_at * 1000 <= this.now();
  }

  /** Public representation of a link. */
  present(link, baseUrl = this.config.baseUrl) {
    const status = !link.is_active ? 'disabled' : this.isExpired(link) ? 'expired' : 'active';
    return {
      short_code: link.short_code,
      short_url: `${baseUrl.replace(/\/+$/, '')}/${link.short_code}`,
      long_url: link.long_url,
      owner_id: link.owner_id,
      created_at: link.created_at,
      expires_at: typeof link.expires_at === 'number' ? new Date(link.expires_at * 1000).toISOString() : null,
      redirect_type: link.redirect_type,
      custom_alias: Boolean(link.custom_alias),
      is_active: Boolean(link.is_active),
      disabled_at: link.disabled_at || null,
      status,
    };
  }

  /**
   * Create a short link.
   * @param {object} input
   * @param {string} input.ownerId
   * @param {string} input.longUrl
   * @param {string} [input.customAlias]
   * @param {string|number} [input.expiresAt]   ISO-8601 or epoch seconds
   * @param {number|string} [input.redirectType] 301 or 302 (default 302)
   * @param {string} [input.baseUrl]            public base URL for short links
   */
  async createLink({ ownerId, longUrl, customAlias, expiresAt, redirectType, baseUrl = this.config.baseUrl }) {
    const ownHosts = [hostOf(baseUrl), hostOf(this.config.baseUrl)];
    const long_url = validateLongUrl(longUrl, { ownHosts, blocklist: this.config.blocklist });
    const redirect_type = parseRedirectType(redirectType);
    const nowMs = this.now();
    const expires_at = parseExpiry(expiresAt, nowMs);
    const fields = {
      long_url,
      owner_id: ownerId,
      created_at: new Date(nowMs).toISOString(),
      expires_at,
      redirect_type,
      is_active: true,
    };

    let link;
    if (customAlias !== undefined && customAlias !== null && customAlias !== '') {
      link = await this.repo.createLink({ short_code: validateAlias(customAlias), ...fields, custom_alias: true });
    } else {
      // counter range -> permutation -> Base62, e.g. 1042 -> 2.1e12 -> "aZ3kQ9x"
      for (let attempt = 1; !link; attempt += 1) {
        const code = encode(permute(await this.allocator.nextId()), CODE_LENGTH);
        try {
          link = await this.repo.createLink({ short_code: code, ...fields, custom_alias: false });
        } catch (err) {
          // Only possible if someone grabbed this exact code as a custom alias.
          if (err.code !== 'ALIAS_TAKEN') throw err;
          if (attempt >= MAX_GENERATE_ATTEMPTS) {
            throw new AppError(503, 'CODE_GENERATION_FAILED', 'Could not generate a unique short code, please retry');
          }
        }
      }
    }
    this.cache.delete(link.short_code); // drop any cached "not found" for this code
    return this.present(link, baseUrl);
  }

  /**
   * The hot path: look up a code and decide where to redirect.
   * Cache-aside: cache first, then the database; the click is recorded asynchronously.
   */
  async resolve(code, { country, referrer, countClick = true } = {}) {
    if (typeof code !== 'string' || !CODE_PATTERN.test(code)) throw new AppError(404, 'NOT_FOUND', 'Short link not found');
    const link = await this.cache.getOrLoad(code, () => this.repo.getLink(code), this.config.cacheTtlS * 1000);
    if (!link) throw new AppError(404, 'NOT_FOUND', 'Short link not found');
    if (!link.is_active) throw new AppError(410, 'LINK_DISABLED', 'This short link has been disabled by its owner');
    if (this.isExpired(link)) throw new AppError(410, 'LINK_EXPIRED', 'This short link has expired');
    if (countClick) {
      await this.clicks.publish(clickEvent({ shortCode: code, at: new Date(this.now()), country, referrer }));
    }
    return { status: link.redirect_type === 301 ? 301 : 302, location: link.long_url };
  }

  async #ownedLink(code, ownerId) {
    if (typeof code !== 'string' || !CODE_PATTERN.test(code)) throw new AppError(404, 'NOT_FOUND', 'Link not found');
    const link = await this.repo.getLink(code);
    if (!link) throw new AppError(404, 'NOT_FOUND', 'Link not found');
    if (link.owner_id !== ownerId) throw new AppError(403, 'FORBIDDEN', 'You do not own this link');
    return link;
  }

  async getLink(code, ownerId, baseUrl = this.config.baseUrl) {
    return this.present(await this.#ownedLink(code, ownerId), baseUrl);
  }

  async listLinks(ownerId, { limit, cursor, includeStats = false, baseUrl = this.config.baseUrl } = {}) {
    const page = await this.repo.listLinksByOwner(ownerId, { limit: parseLimit(limit), cursor: cursor || null });
    const items = page.items.map((l) => this.present(l, baseUrl));
    if (includeStats) {
      const to = isoDate(this.now());
      const from = addDays(to, -(DEFAULT_STATS_DAYS - 1));
      await Promise.all(
        items.map(async (item) => {
          const rows = await this.repo.getDailyStats(item.short_code, from, to);
          item.clicks_30d = rows.reduce((sum, r) => sum + r.clicks, 0);
        }),
      );
    }
    return { items, next_cursor: page.nextCursor };
  }

  /** Soft delete: the record stays (for audit/stats) but redirects return 410. */
  async disableLink(code, ownerId, baseUrl = this.config.baseUrl) {
    const link = await this.#ownedLink(code, ownerId);
    const updated = link.is_active
      ? await this.repo.updateLink(code, { is_active: false, disabled_at: new Date(this.now()).toISOString() })
      : link;
    this.cache.delete(code); // invalidate so the next redirect sees "disabled"
    return this.present(updated, baseUrl);
  }

  async getStats(code, ownerId, { from, to } = {}) {
    await this.#ownedLink(code, ownerId);
    const end = to || isoDate(this.now());
    const start = from || addDays(end, -(DEFAULT_STATS_DAYS - 1));
    if (!validDate(start) || !validDate(end)) throw new AppError(400, 'INVALID_DATE_RANGE', 'from and to must be dates in YYYY-MM-DD format');
    if (start > end) throw new AppError(400, 'INVALID_DATE_RANGE', 'from must be on or before to');
    const span = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS + 1;
    if (span > MAX_STATS_DAYS) throw new AppError(400, 'INVALID_DATE_RANGE', `The range can cover at most ${MAX_STATS_DAYS} days`);

    const rows = await this.repo.getDailyStats(code, start, end);
    const byDate = new Map(rows.map((r) => [r.date, r]));
    const countries = {};
    const referrers = {};
    const days = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const r = byDate.get(d);
      days.push({ date: d, clicks: r ? r.clicks : 0 });
      if (r) {
        for (const [k, n] of Object.entries(r.countries || {})) countries[k] = (countries[k] || 0) + n;
        for (const [k, n] of Object.entries(r.referrers || {})) referrers[k] = (referrers[k] || 0) + n;
      }
    }
    return {
      short_code: code,
      from: start,
      to: end,
      total_clicks: days.reduce((s, d) => s + d.clicks, 0),
      days,
      top_countries: topN(countries),
      top_referrers: topN(referrers),
      note: 'Click statistics are aggregated asynchronously and may lag a few seconds behind real time.',
    };
  }
}
