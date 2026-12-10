import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LinkService } from '../src/linkService.js';
import { MemoryRepository } from '../src/repositories/memoryRepository.js';
import { FileRepository } from '../src/repositories/fileRepository.js';
import { IdAllocator } from '../src/idAllocator.js';
import { TtlLruCache } from '../src/cache.js';
import { ClickQueue } from '../src/clickQueue.js';
import { loadConfig } from '../src/config.js';
import { decode } from '../src/base62.js';
import { unpermute } from '../src/permutation.js';

const START = Date.parse('2026-12-10T09:00:00Z');

function setup({ repo = new MemoryRepository(), blockSize = 1000 } = {}) {
  let t = START;
  const now = () => t;
  const config = loadConfig({}, { storage: 'memory', baseUrl: 'https://lnk.example', idBlockSize: blockSize });
  const cache = new TtlLruCache({ now, defaultTtlMs: config.cacheTtlS * 1000 });
  const clicks = new ClickQueue({ sink: (agg) => repo.incrementDailyStats(agg), flushIntervalMs: 60_000 });
  const allocator = new IdAllocator({ store: repo, blockSize });
  const service = new LinkService({ repo, allocator, cache, clicks, config, now });
  return { service, repo, cache, clicks, advance: (ms) => (t += ms) };
}

const expectError = (promise, status, code) =>
  assert.rejects(promise, (err) => {
    assert.equal(err.status, status, `status: ${err.message}`);
    assert.equal(err.code, code);
    return true;
  });

test('creates a 7-character Base62 code backed by a permuted counter ID', async () => {
  const { service, clicks } = setup();
  const link = await service.createLink({ ownerId: 'u1', longUrl: 'https://example.com/a/very/long/page' });
  assert.match(link.short_code, /^[0-9a-zA-Z]{7}$/);
  assert.equal(link.short_url, `https://lnk.example/${link.short_code}`);
  assert.equal(link.redirect_type, 302);
  assert.equal(link.status, 'active');
  assert.equal(link.expires_at, null);
  assert.equal(unpermute(decode(link.short_code)), 0, 'first ID of the first block');
  const second = await service.createLink({ ownerId: 'u1', longUrl: 'https://example.com/2' });
  assert.equal(unpermute(decode(second.short_code)), 1);
  await clicks.close();
});

test('resolves with 302 by default and 301 when requested', async () => {
  const { service, clicks } = setup();
  const temp = await service.createLink({ ownerId: 'u1', longUrl: 'https://example.com/t' });
  const perm = await service.createLink({ ownerId: 'u1', longUrl: 'https://example.com/p', redirectType: 301 });
  assert.deepEqual(await service.resolve(temp.short_code), { status: 302, location: 'https://example.com/t' });
  assert.deepEqual(await service.resolve(perm.short_code), { status: 301, location: 'https://example.com/p' });
  await expectError(service.createLink({ ownerId: 'u1', longUrl: 'https://example.com', redirectType: 307 }), 400, 'INVALID_REDIRECT_TYPE');
  await clicks.close();
});

test('custom aliases: valid, conflicting (409), invalid and reserved (400)', async () => {
  const { service, clicks } = setup();
  const a = await service.createLink({ ownerId: 'u1', longUrl: 'https://example.com', customAlias: 'spring-sale' });
  assert.equal(a.short_code, 'spring-sale');
  assert.equal(a.custom_alias, true);
  await expectError(service.createLink({ ownerId: 'u2', longUrl: 'https://example.org', customAlias: 'spring-sale' }), 409, 'ALIAS_TAKEN');
  await expectError(service.createLink({ ownerId: 'u1', longUrl: 'https://example.com', customAlias: 'abc' }), 400, 'INVALID_ALIAS');
  await expectError(service.createLink({ ownerId: 'u1', longUrl: 'https://example.com', customAlias: 'has space' }), 400, 'INVALID_ALIAS');
  await expectError(service.createLink({ ownerId: 'u1', longUrl: 'https://example.com', customAlias: 'a'.repeat(31) }), 400, 'INVALID_ALIAS');
  await expectError(service.createLink({ ownerId: 'u1', longUrl: 'https://example.com', customAlias: 'Admin' }), 400, 'ALIAS_RESERVED');
  await clicks.close();
});

test('unknown codes return 404 and are negatively cached', async () => {
  const { service, cache, clicks } = setup();
  await expectError(service.resolve('nope1234'), 404, 'NOT_FOUND');
  await expectError(service.resolve('bad code!'), 404, 'NOT_FOUND');
  assert.equal(cache.get('nope1234'), null);
  // Creating the alias afterwards must clear the cached "not found".
  await service.createLink({ ownerId: 'u1', longUrl: 'https://example.com', customAlias: 'nope1234' });
  assert.equal((await service.resolve('nope1234')).status, 302);
  await clicks.close();
});

test('expired links return 410 LINK_EXPIRED', async () => {
  const { service, advance, clicks } = setup();
  const link = await service.createLink({ ownerId: 'u1', longUrl: 'https://example.com', expiresAt: '2026-12-10T10:00:00Z' });
  assert.equal(link.expires_at, '2026-12-10T10:00:00.000Z');
  assert.equal((await service.resolve(link.short_code)).status, 302);
  advance(60 * 60 * 1000 + 1);
  await expectError(service.resolve(link.short_code), 410, 'LINK_EXPIRED');
  await expectError(service.createLink({ ownerId: 'u1', longUrl: 'https://example.com', expiresAt: '2020-01-01T00:00:00Z' }), 400, 'INVALID_EXPIRY');
  await expectError(service.createLink({ ownerId: 'u1', longUrl: 'https://example.com', expiresAt: 'tomorrow' }), 400, 'INVALID_EXPIRY');
  await clicks.close();
});

test('disabled links return 410 even when the redirect was cached', async () => {
  const { service, cache, clicks } = setup();
  const link = await service.createLink({ ownerId: 'u1', longUrl: 'https://example.com' });
  await service.resolve(link.short_code); // warms the cache
  assert.ok(cache.get(link.short_code));
  const disabled = await service.disableLink(link.short_code, 'u1');
  assert.equal(disabled.is_active, false);
  assert.equal(disabled.status, 'disabled');
  await expectError(service.resolve(link.short_code), 410, 'LINK_DISABLED');
  // Disabling twice is harmless (idempotent).
  assert.equal((await service.disableLink(link.short_code, 'u1')).status, 'disabled');
  await clicks.close();
});

test('only the owner can read, disable or see stats (403)', async () => {
  const { service, clicks } = setup();
  const link = await service.createLink({ ownerId: 'alice', longUrl: 'https://example.com' });
  await expectError(service.getLink(link.short_code, 'bob'), 403, 'FORBIDDEN');
  await expectError(service.disableLink(link.short_code, 'bob'), 403, 'FORBIDDEN');
  await expectError(service.getStats(link.short_code, 'bob'), 403, 'FORBIDDEN');
  await expectError(service.getLink('zzzz9999', 'alice'), 404, 'NOT_FOUND');
  assert.equal((await service.getLink(link.short_code, 'alice')).long_url, 'https://example.com/');
  await clicks.close();
});

test('lists my links newest first with cursor pagination', async () => {
  const { service, advance, clicks } = setup();
  for (let i = 0; i < 5; i += 1) {
    await service.createLink({ ownerId: 'u1', longUrl: `https://example.com/${i}` });
    advance(1000);
  }
  await service.createLink({ ownerId: 'someone-else', longUrl: 'https://example.com/x' });
  const page1 = await service.listLinks('u1', { limit: 2 });
  assert.deepEqual(page1.items.map((l) => l.long_url), ['https://example.com/4', 'https://example.com/3']);
  const page2 = await service.listLinks('u1', { limit: 2, cursor: page1.next_cursor });
  assert.deepEqual(page2.items.map((l) => l.long_url), ['https://example.com/2', 'https://example.com/1']);
  const page3 = await service.listLinks('u1', { limit: 2, cursor: page2.next_cursor });
  assert.deepEqual(page3.items.map((l) => l.long_url), ['https://example.com/0']);
  assert.equal(page3.next_cursor, null);
  await expectError(service.listLinks('u1', { limit: 500 }), 400, 'INVALID_LIMIT');
  await expectError(service.listLinks('u1', { cursor: '%%%' }), 400, 'INVALID_CURSOR');
  await clicks.close();
});

test('clicks are counted asynchronously into daily stats', async () => {
  const { service, clicks } = setup();
  const link = await service.createLink({ ownerId: 'u1', longUrl: 'https://example.com' });
  await service.resolve(link.short_code, { country: 'IN', referrer: 'news.example' });
  await service.resolve(link.short_code, { country: 'US' });
  await service.resolve(link.short_code, { countClick: false }); // e.g. HEAD request
  let stats = await service.getStats(link.short_code, 'u1');
  assert.equal(stats.total_clicks, 0, 'not yet aggregated');
  await clicks.flush();
  stats = await service.getStats(link.short_code, 'u1');
  assert.equal(stats.total_clicks, 2);
  assert.equal(stats.days.length, 30);
  assert.equal(stats.to, '2026-12-10');
  assert.equal(stats.days.at(-1).clicks, 2);
  assert.deepEqual(stats.top_countries, [{ key: 'IN', clicks: 1 }, { key: 'US', clicks: 1 }]);
  const list = await service.listLinks('u1', { includeStats: true });
  assert.equal(list.items[0].clicks_30d, 2);
  await expectError(service.getStats(link.short_code, 'u1', { from: '2026-12-11', to: '2026-12-10' }), 400, 'INVALID_DATE_RANGE');
  await expectError(service.getStats(link.short_code, 'u1', { from: '2026-02-30' }), 400, 'INVALID_DATE_RANGE');
  await expectError(service.getStats(link.short_code, 'u1', { from: '2020-01-01', to: '2026-12-10' }), 400, 'INVALID_DATE_RANGE');
  await clicks.close();
});

test('rejects unsafe destinations and links back to the service', async () => {
  const { service, clicks } = setup();
  await expectError(service.createLink({ ownerId: 'u1', longUrl: 'javascript:alert(1)' }), 400, 'INVALID_URL');
  await expectError(service.createLink({ ownerId: 'u1', longUrl: 'https://lnk.example/abc1234' }), 400, 'INVALID_URL');
  await clicks.close();
});

test('file repository persists links and counters across restarts', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'linklite-test-'));
  try {
    const first = setup({ repo: await FileRepository.open(dir), blockSize: 10 });
    const a = await first.service.createLink({ ownerId: 'u1', longUrl: 'https://example.com/a' });
    await first.clicks.close();
    await first.repo.close();

    const second = setup({ repo: await FileRepository.open(dir), blockSize: 10 });
    assert.equal((await second.service.resolve(a.short_code)).location, 'https://example.com/a');
    const b = await second.service.createLink({ ownerId: 'u1', longUrl: 'https://example.com/b' });
    assert.notEqual(b.short_code, a.short_code);
    assert.equal(unpermute(decode(b.short_code)), 10, 'restart continues from the next block, never reusing IDs');
    await second.clicks.close();
    await second.repo.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
