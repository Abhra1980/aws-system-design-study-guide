// Wires everything together and exposes one function: handle(request) -> response.
// Both adapters (src/server.js for node:http, src/lambda.js for API Gateway)
// translate their native request format into this normalised shape:
//   { method, path, query: URLSearchParams, headers: {lower-case: value},
//     body: string|null, ip, baseUrl?, requestId?, jwtSub?, bodyTooLarge? }
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Router } from './http/router.js';
import { AppError } from './errors.js';
import { createRepository } from './repositories/index.js';
import { IdAllocator } from './idAllocator.js';
import { TtlLruCache } from './cache.js';
import { TokenBucketLimiter } from './rateLimiter.js';
import { ClickQueue, SqsClickPublisher } from './clickQueue.js';
import { LinkService } from './linkService.js';

export const MAX_BODY_BYTES = 16 * 1024;
const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,100}$/;

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

const HTML_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const json = (status, body, headers = {}) => ({
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  body: JSON.stringify(body),
});

function parseJsonBody(body) {
  if (body === null || body === undefined || body === '') {
    throw new AppError(400, 'INVALID_JSON', 'Request body must be a JSON object');
  }
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', `Request body must be at most ${MAX_BODY_BYTES} bytes`);
  }
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError(400, 'INVALID_JSON', 'Request body must be a JSON object');
  }
  return parsed;
}

function referrerHost(value) {
  if (!value) return 'direct';
  try {
    return new URL(value).hostname || 'direct';
  } catch {
    return 'direct';
  }
}

/** Who is calling? A Cognito JWT "sub" on AWS, or the X-User-Id header locally. */
function identity(req) {
  if (req.jwtSub) return req.jwtSub;
  const header = req.headers['x-user-id'];
  if (header === undefined || header === '') return null;
  if (!USER_ID_PATTERN.test(header) || header === 'anonymous') {
    throw new AppError(400, 'INVALID_USER_ID', 'X-User-Id must be 1-64 characters: letters, digits, "_" or "-"');
  }
  return header;
}

function requireIdentity(req) {
  const id = identity(req);
  if (!id) throw new AppError(401, 'UNAUTHENTICATED', 'Send an X-User-Id header (local stand-in for a Cognito JWT)');
  return id;
}

function loadIndexHtml(publicDir) {
  try {
    return readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  } catch {
    return '<!doctype html><title>LinkLite</title><p>LinkLite API is running.</p>';
  }
}

/**
 * Build the application.
 * @param {object} config  from loadConfig()
 * @param {object} [deps]  optional overrides: repo, now, log
 */
export async function createApp(config, deps = {}) {
  const repo = deps.repo || (await createRepository(config));
  const now = deps.now || Date.now;
  const log = deps.log || ((entry) => console.log(JSON.stringify(entry)));
  const logError = (msg, err) => console.error(JSON.stringify({ level: 'error', msg, error: err?.message || String(err) }));

  const cache = new TtlLruCache({
    maxEntries: config.cacheMaxEntries,
    defaultTtlMs: config.cacheTtlS * 1000,
    negativeTtlMs: config.negativeCacheTtlS * 1000,
    now,
  });
  const allocator = new IdAllocator({ store: repo, counterName: 'links', blockSize: config.idBlockSize });
  const clicks = config.clickQueueUrl
    ? new SqsClickPublisher({ queueUrl: config.clickQueueUrl, region: config.awsRegion, onError: logError })
    : new ClickQueue({ sink: (agg) => repo.incrementDailyStats(agg), flushIntervalMs: config.clickFlushMs, onError: logError });
  const limiter = TokenBucketLimiter.perMinute(config.rateLimitPerMin, { now });
  const service = new LinkService({ repo, allocator, cache, clicks, config, now });
  const indexHtml = loadIndexHtml(config.publicDir);
  const startedAt = Date.now();

  const router = new Router()
    .add('GET', '/healthz', async () =>
      json(200, {
        status: 'ok',
        service: 'linklite',
        storage: repo.kind,
        uptime_s: Math.round((Date.now() - startedAt) / 1000),
        cache: { entries: cache.size, ...cache.stats },
      }),
    )
    .add('GET', '/', async () => ({
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': HTML_CSP, 'cache-control': 'no-cache' },
      body: indexHtml,
    }))
    .add('GET', '/favicon.ico', async () => ({ status: 204, headers: {}, body: '' }))
    .add('POST', '/v1/links', async (req) => {
      const body = parseJsonBody(req.body);
      const link = await service.createLink({
        ownerId: identity(req) || 'anonymous',
        longUrl: body.long_url,
        customAlias: body.custom_alias,
        expiresAt: body.expires_at,
        redirectType: body.redirect_type,
        baseUrl: req.publicBaseUrl,
      });
      return json(201, link, { location: `/v1/links/${encodeURIComponent(link.short_code)}` });
    })
    .add('GET', '/v1/links', async (req) =>
      json(
        200,
        await service.listLinks(requireIdentity(req), {
          limit: req.query.get('limit'),
          cursor: req.query.get('cursor'),
          includeStats: req.query.get('include_stats') === 'true',
          baseUrl: req.publicBaseUrl,
        }),
      ),
    )
    .add('GET', '/v1/links/:code', async (req) => json(200, await service.getLink(req.params.code, requireIdentity(req), req.publicBaseUrl)))
    .add('DELETE', '/v1/links/:code', async (req) =>
      json(200, await service.disableLink(req.params.code, requireIdentity(req), req.publicBaseUrl)),
    )
    .add('GET', '/v1/links/:code/stats', async (req) =>
      json(
        200,
        await service.getStats(req.params.code, requireIdentity(req), {
          from: req.query.get('from') || undefined,
          to: req.query.get('to') || undefined,
        }),
      ),
    )
    // The hot path. Registered last so it never shadows the routes above.
    .add(['GET', 'HEAD'], '/:code', async (req) => {
      const result = await service.resolve(req.params.code, {
        country: req.headers['cloudfront-viewer-country'],
        referrer: referrerHost(req.headers.referer),
        countClick: req.method === 'GET',
      });
      return {
        status: result.status,
        headers: {
          location: result.location,
          // 302: every click must reach us (analytics). 301: browsers may cache it.
          'cache-control': result.status === 301 ? 'public, max-age=86400' : 'private, no-store',
        },
        body: '',
      };
    });

  function errorResponse(err, requestId) {
    if (err instanceof AppError) {
      return json(err.status, { error: { code: err.code, message: err.message, request_id: requestId } }, err.headers);
    }
    logError('unhandled error', err);
    return json(500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', request_id: requestId } });
  }

  /** Handle one normalised request. Never throws. */
  async function handle(raw) {
    const started = performance.now();
    const incomingId = raw.headers['x-request-id'];
    const requestId = incomingId && REQUEST_ID_PATTERN.test(incomingId) ? incomingId : raw.requestId || randomUUID();
    const req = { ...raw, requestId, publicBaseUrl: config.baseUrl || raw.baseUrl || '' };
    let rate = null;
    let res;
    try {
      if (raw.bodyTooLarge) throw new AppError(413, 'PAYLOAD_TOO_LARGE', `Request body must be at most ${MAX_BODY_BYTES} bytes`);
      const match = router.match(req.method, req.path);
      if (!match) throw new AppError(404, 'NOT_FOUND', 'Route not found');
      if (match.allowed) {
        throw new AppError(405, 'METHOD_NOT_ALLOWED', `Use one of: ${match.allowed.join(', ')}`, { headers: { allow: match.allowed.join(', ') } });
      }
      if (req.path.startsWith('/v1/')) {
        let key;
        try {
          key = identity(req);
        } catch {
          key = null;
        }
        rate = limiter.take(key ? `user:${key}` : `ip:${req.ip || 'unknown'}`);
        if (!rate.allowed) {
          throw new AppError(429, 'RATE_LIMITED', 'Too many requests - please slow down', {
            headers: { 'retry-after': String(rate.retryAfterSeconds) },
          });
        }
      }
      res = await match.handler({ ...req, params: match.params });
    } catch (err) {
      res = errorResponse(err, requestId);
    }
    const rateHeaders = rate
      ? { 'x-ratelimit-limit': String(rate.limit), 'x-ratelimit-remaining': String(rate.remaining), 'x-ratelimit-reset': String(rate.resetSeconds) }
      : {};
    res.headers = { ...SECURITY_HEADERS, ...rateHeaders, ...res.headers, 'x-request-id': requestId };
    if (config.logRequests) {
      log({
        level: 'info',
        msg: 'request',
        request_id: requestId,
        method: req.method,
        path: req.path,
        status: res.status,
        duration_ms: Math.round((performance.now() - started) * 10) / 10,
      });
    }
    return res;
  }

  async function close() {
    await clicks.close();
    await repo.close();
  }

  return { handle, close, service, repo, cache, clicks, limiter, config };
}
