// Integration test: boots the real HTTP server on an ephemeral port and drives
// the full flow create -> redirect -> stats -> disable -> 410.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server.js';

let srv;
const user = { 'x-user-id': 'it_user_1' };

before(async () => {
  srv = await startServer({ storage: 'memory', port: 0, logRequests: false, clickFlushMs: 20 }, {});
});
after(async () => {
  await srv.close();
});

const call = (method, path, { body, headers = {} } = {}) =>
  fetch(srv.url + path, {
    method,
    redirect: 'manual',
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

async function waitFor(fn, timeoutMs = 2000) {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 25));
  }
}

test('health check and web UI', async () => {
  const health = await call('GET', '/healthz');
  assert.equal(health.status, 200);
  assert.equal((await health.json()).storage, 'memory');
  const home = await call('GET', '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await home.text(), /LinkLite/);
});

test('create -> redirect (302) -> stats -> disable -> 410', async () => {
  // 1. create
  const created = await call('POST', '/v1/links', { body: { long_url: 'https://www.example.com/docs/getting-started?ref=it' }, headers: user });
  assert.equal(created.status, 201);
  const link = await created.json();
  assert.match(link.short_code, /^[0-9a-zA-Z]{7}$/);
  assert.equal(link.short_url, `http://localhost:${srv.port}/${link.short_code}`);
  assert.equal(created.headers.get('location'), `/v1/links/${link.short_code}`);
  assert.ok(created.headers.get('x-request-id'));
  assert.equal(created.headers.get('x-ratelimit-limit'), '60');

  // 2. redirect
  const redirect = await call('GET', `/${link.short_code}`, { headers: { referer: 'https://news.example.org/post', 'cloudfront-viewer-country': 'IN' } });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), 'https://www.example.com/docs/getting-started?ref=it');
  assert.equal(redirect.headers.get('cache-control'), 'private, no-store');

  // HEAD is answered but not counted as a click
  const head = await call('HEAD', `/${link.short_code}`);
  assert.equal(head.status, 302);

  // 3. stats (aggregated asynchronously)
  const stats = await waitFor(async () => {
    const s = await (await call('GET', `/v1/links/${link.short_code}/stats`, { headers: user })).json();
    return s.total_clicks >= 1 ? s : null;
  });
  assert.equal(stats.total_clicks, 1);
  assert.deepEqual(stats.top_countries, [{ key: 'IN', clicks: 1 }]);
  assert.deepEqual(stats.top_referrers, [{ key: 'news.example.org', clicks: 1 }]);

  const list = await (await call('GET', '/v1/links?include_stats=true', { headers: user })).json();
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].clicks_30d, 1);

  // 4. disable (soft delete)
  const disabled = await call('DELETE', `/v1/links/${link.short_code}`, { headers: user });
  assert.equal(disabled.status, 200);
  assert.equal((await disabled.json()).status, 'disabled');

  // 5. now 410 Gone
  const gone = await call('GET', `/${link.short_code}`);
  assert.equal(gone.status, 410);
  const body = await gone.json();
  assert.equal(body.error.code, 'LINK_DISABLED');
  assert.equal(body.error.request_id, gone.headers.get('x-request-id'));
});

test('301 links are cacheable by browsers', async () => {
  const link = await (await call('POST', '/v1/links', { body: { long_url: 'https://example.com/forever', redirect_type: 301, custom_alias: 'forever-link' }, headers: user })).json();
  const res = await call('GET', '/forever-link');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=86400');
  assert.equal(link.short_code, 'forever-link');
  const dup = await call('POST', '/v1/links', { body: { long_url: 'https://example.com/other', custom_alias: 'forever-link' }, headers: user });
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).error.code, 'ALIAS_TAKEN');
});

test('consistent JSON error envelope', async () => {
  const notFound = await call('GET', '/doesNotExist1');
  assert.equal(notFound.status, 404);
  const nf = await notFound.json();
  assert.deepEqual(Object.keys(nf.error).sort(), ['code', 'message', 'request_id']);

  const badJson = await call('POST', '/v1/links', { body: '{not json', headers: user });
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error.code, 'INVALID_JSON');

  const badUrl = await call('POST', '/v1/links', { body: { long_url: 'http://169.254.169.254/latest/meta-data' } });
  assert.equal(badUrl.status, 400);
  assert.equal((await badUrl.json()).error.code, 'INVALID_URL');

  const noAuth = await call('GET', '/v1/links');
  assert.equal(noAuth.status, 401);

  const wrongMethod = await call('PUT', '/v1/links');
  assert.equal(wrongMethod.status, 405);
  assert.match(wrongMethod.headers.get('allow'), /GET/);

  const tooBig = await call('POST', '/v1/links', { body: JSON.stringify({ long_url: 'https://example.com', pad: 'x'.repeat(20_000) }), headers: user });
  assert.equal(tooBig.status, 413);

  const echoed = await call('GET', '/healthz', { headers: { 'x-request-id': 'trace-abc-123' } });
  assert.equal(echoed.headers.get('x-request-id'), 'trace-abc-123');
});

test('rate limiting returns 429 with Retry-After', async () => {
  const small = await startServer({ storage: 'memory', port: 0, logRequests: false, rateLimitPerMin: 3 }, {});
  try {
    const statuses = [];
    let last;
    for (let i = 0; i < 4; i += 1) {
      last = await fetch(`${small.url}/v1/links`, { headers: { 'x-user-id': 'flooder' } });
      statuses.push(last.status);
    }
    assert.deepEqual(statuses, [200, 200, 200, 429]);
    assert.equal(last.headers.get('retry-after'), '20');
    assert.equal(last.headers.get('x-ratelimit-remaining'), '0');
    assert.equal((await last.json()).error.code, 'RATE_LIMITED');
  } finally {
    await small.close();
  }
});
