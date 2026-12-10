// In-memory repository. Mirrors the DynamoDB tables from the design:
//   links            PK short_code              (+ "GSI" owner_id / created_at)
//   id_ranges        PK counter_name            next_value
//   link_daily_stats PK short_code, SK date     clicks, countries, referrers
import { AppError } from '../errors.js';

const clone = (v) => (v === null || v === undefined ? v : structuredClone(v));

export function encodeCursor(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

export function decodeCursor(cursor) {
  if (!cursor) return null;
  try {
    return JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
  } catch {
    throw new AppError(400, 'INVALID_CURSOR', 'cursor is not valid');
  }
}

export class MemoryRepository {
  constructor() {
    this.kind = 'memory';
    this.links = new Map();
    this.counters = new Map();
    this.stats = new Map(); // `${short_code}|${date}` -> row
  }

  /** Insert a new link. Fails with 409 if the short code already exists (conditional put). */
  async createLink(link) {
    if (this.links.has(link.short_code)) {
      throw new AppError(409, 'ALIAS_TAKEN', `The short code "${link.short_code}" is already taken`);
    }
    this.links.set(link.short_code, clone(link));
    return clone(link);
  }

  async getLink(shortCode) {
    return clone(this.links.get(shortCode) ?? null);
  }

  /** Newest first, cursor-paginated - same shape as a DynamoDB GSI query. */
  async listLinksByOwner(ownerId, { limit = 20, cursor = null } = {}) {
    const after = decodeCursor(cursor);
    const mine = [...this.links.values()]
      .filter((l) => l.owner_id === ownerId)
      .sort((a, b) => (a.created_at === b.created_at ? b.short_code.localeCompare(a.short_code) : b.created_at.localeCompare(a.created_at)));
    const startIdx = after
      ? mine.findIndex(
          (l) => l.created_at < after.created_at || (l.created_at === after.created_at && l.short_code.localeCompare(after.short_code) < 0),
        )
      : 0;
    const page = startIdx === -1 ? [] : mine.slice(startIdx, startIdx + limit);
    const hasMore = startIdx !== -1 && startIdx + limit < mine.length;
    const last = page[page.length - 1];
    return {
      items: page.map(clone),
      nextCursor: hasMore && last ? encodeCursor({ created_at: last.created_at, short_code: last.short_code }) : null,
    };
  }

  async updateLink(shortCode, patch) {
    const current = this.links.get(shortCode);
    if (!current) throw new AppError(404, 'NOT_FOUND', 'Link not found');
    const updated = { ...current, ...patch };
    this.links.set(shortCode, updated);
    return clone(updated);
  }

  /** Atomically reserve `size` IDs; returns the first ID of the block. */
  async reserveIdBlock(counterName, size) {
    const start = this.counters.get(counterName) || 0;
    this.counters.set(counterName, start + size);
    return start;
  }

  async incrementDailyStats({ short_code, date, clicks, countries = {}, referrers = {} }) {
    const k = `${short_code}|${date}`;
    const row = this.stats.get(k) || { short_code, date, clicks: 0, countries: {}, referrers: {} };
    row.clicks += clicks;
    for (const [c, n] of Object.entries(countries)) row.countries[c] = (row.countries[c] || 0) + n;
    for (const [r, n] of Object.entries(referrers)) row.referrers[r] = (row.referrers[r] || 0) + n;
    this.stats.set(k, row);
  }

  /** Daily rows for from..to (inclusive, YYYY-MM-DD), oldest first. */
  async getDailyStats(shortCode, from, to) {
    return [...this.stats.values()]
      .filter((r) => r.short_code === shortCode && r.date >= from && r.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(clone);
  }

  async close() {}
}
