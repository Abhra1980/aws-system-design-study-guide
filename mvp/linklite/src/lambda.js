// AWS Lambda entry points.
//   handler                 API Gateway HTTP API (payload v2) -> same app as the local server
//   clickAggregatorHandler  SQS batch of link.clicked events -> link_daily_stats counters
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { aggregateEvents } from './clickQueue.js';

let appPromise = null;

/** One app per Lambda execution environment, reused across invocations (warm starts). */
export function getApp() {
  if (!appPromise) {
    const env = { ...process.env, STORAGE: process.env.STORAGE || 'dynamodb', BASE_URL: process.env.BASE_URL ?? '' };
    appPromise = createApp(loadConfig(env)).catch((err) => {
      appPromise = null; // let the next invocation retry
      throw err;
    });
  }
  return appPromise;
}

/** API Gateway HTTP API (v2) event -> normalised app request. */
export function fromApiGatewayV2(event) {
  const ctx = event.requestContext || {};
  const httpCtx = ctx.http || {};
  const headers = {};
  for (const [k, v] of Object.entries(event.headers || {})) headers[k.toLowerCase()] = v;
  let body = event.body ?? null;
  if (body && event.isBase64Encoded) body = Buffer.from(body, 'base64').toString('utf8');
  const domain = ctx.domainName || headers.host;
  return {
    method: httpCtx.method || 'GET',
    path: event.rawPath || httpCtx.path || '/',
    query: new URLSearchParams(event.rawQueryString || ''),
    headers,
    body,
    ip: httpCtx.sourceIp,
    requestId: ctx.requestId,
    baseUrl: domain ? `https://${domain}` : '',
    // Present when a Cognito JWT authorizer is attached to the route.
    jwtSub: ctx.authorizer?.jwt?.claims?.sub,
  };
}

/** Normalised app response -> API Gateway HTTP API (v2) response. */
export function toApiGatewayV2Response(res) {
  return { statusCode: res.status, headers: res.headers, body: res.body ?? '', isBase64Encoded: false };
}

export async function handler(event) {
  const app = await getApp();
  const res = await app.handle(fromApiGatewayV2(event));
  // With the in-process queue (no CLICK_QUEUE_URL) flush before Lambda freezes the instance.
  await app.clicks.flush();
  return toApiGatewayV2Response(res);
}

/**
 * SQS consumer. Many click messages become a handful of counter updates.
 * Uses partial batch responses: only messages whose aggregate failed are retried
 * (and land in the DLQ after maxReceiveCount attempts).
 */
export async function clickAggregatorHandler(event) {
  const app = await getApp();
  const failures = [];
  const idsByKey = new Map();
  const events = [];
  for (const record of event.Records || []) {
    try {
      const e = JSON.parse(record.body);
      const key = `${e.short_code}|${String(e.ts || '').slice(0, 10)}`;
      if (!idsByKey.has(key)) idsByKey.set(key, []);
      idsByKey.get(key).push(record.messageId);
      events.push(e);
    } catch {
      failures.push({ itemIdentifier: record.messageId });
    }
  }
  for (const agg of aggregateEvents(events)) {
    try {
      await app.repo.incrementDailyStats(agg);
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', msg: 'stats update failed', short_code: agg.short_code, error: err?.message }));
      for (const id of idsByKey.get(`${agg.short_code}|${agg.date}`) || []) failures.push({ itemIdentifier: id });
    }
  }
  return { batchItemFailures: failures };
}
