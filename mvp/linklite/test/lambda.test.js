// Exercises the API Gateway (HTTP API v2) adapter and the SQS click aggregator
// with in-memory storage, so no AWS account is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.STORAGE = 'memory';
process.env.LOG_REQUESTS = 'false';
delete process.env.CLICK_QUEUE_URL;

const { handler, clickAggregatorHandler, fromApiGatewayV2, getApp } = await import('../src/lambda.js');
const { clickEvent } = await import('../src/clickQueue.js');

function event(method, rawPath, { body, headers = {}, query = '' } = {}) {
  return {
    version: '2.0',
    rawPath,
    rawQueryString: query,
    headers: { host: 'abc123.execute-api.ap-south-1.amazonaws.com', ...headers },
    body: body === undefined ? undefined : Buffer.from(JSON.stringify(body)).toString('base64'),
    isBase64Encoded: body !== undefined,
    requestContext: {
      domainName: 'abc123.execute-api.ap-south-1.amazonaws.com',
      requestId: 'req-1',
      http: { method, path: rawPath, sourceIp: '203.0.113.7' },
    },
  };
}

test('maps an API Gateway v2 event to the app request shape', () => {
  const req = fromApiGatewayV2(event('POST', '/v1/links', { body: { a: 1 }, query: 'limit=5', headers: { 'X-User-Id': 'u1' } }));
  assert.equal(req.method, 'POST');
  assert.equal(req.path, '/v1/links');
  assert.equal(req.query.get('limit'), '5');
  assert.equal(req.headers['x-user-id'], 'u1');
  assert.equal(req.body, '{"a":1}');
  assert.equal(req.baseUrl, 'https://abc123.execute-api.ap-south-1.amazonaws.com');
  assert.equal(req.ip, '203.0.113.7');
});

test('uses the Cognito JWT subject when an authorizer is attached', () => {
  const e = event('GET', '/v1/links');
  e.requestContext.authorizer = { jwt: { claims: { sub: 'cognito-sub-42' } } };
  assert.equal(fromApiGatewayV2(e).jwtSub, 'cognito-sub-42');
});

test('create and redirect through the Lambda handler', async () => {
  const created = await handler(event('POST', '/v1/links', { body: { long_url: 'https://example.com/lambda' }, headers: { 'x-user-id': 'u1' } }));
  assert.equal(created.statusCode, 201);
  const link = JSON.parse(created.body);
  assert.ok(link.short_url.startsWith('https://abc123.execute-api.ap-south-1.amazonaws.com/'));
  assert.equal(created.headers['x-request-id'], 'req-1');

  const redirect = await handler(event('GET', `/${link.short_code}`));
  assert.equal(redirect.statusCode, 302);
  assert.equal(redirect.headers.location, 'https://example.com/lambda');

  // In-process queue is flushed before the handler returns.
  const stats = await handler(event('GET', `/v1/links/${link.short_code}/stats`, { headers: { 'x-user-id': 'u1' } }));
  assert.equal(JSON.parse(stats.body).total_clicks, 1);
});

test('click aggregator turns an SQS batch into counters and reports bad records', async () => {
  const app = await getApp();
  const at = new Date();
  const records = [
    { messageId: 'm1', body: JSON.stringify(clickEvent({ shortCode: 'agg-test', at, country: 'IN' })) },
    { messageId: 'm2', body: JSON.stringify(clickEvent({ shortCode: 'agg-test', at, country: 'IN' })) },
    { messageId: 'm3', body: 'not-json' },
  ];
  const result = await clickAggregatorHandler({ Records: records });
  assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: 'm3' }]);
  const day = at.toISOString().slice(0, 10);
  const rows = await app.repo.getDailyStats('agg-test', day, day);
  assert.equal(rows[0].clicks, 2);
});

test('failed counter writes mark only the affected messages for retry', async () => {
  const app = await getApp();
  const original = app.repo.incrementDailyStats.bind(app.repo);
  app.repo.incrementDailyStats = async (agg) => {
    if (agg.short_code === 'will-fail') throw new Error('throttled');
    return original(agg);
  };
  try {
    const at = new Date();
    const result = await clickAggregatorHandler({
      Records: [
        { messageId: 'ok-1', body: JSON.stringify(clickEvent({ shortCode: 'fine-code', at })) },
        { messageId: 'bad-1', body: JSON.stringify(clickEvent({ shortCode: 'will-fail', at })) },
        { messageId: 'bad-2', body: JSON.stringify(clickEvent({ shortCode: 'will-fail', at })) },
      ],
    });
    assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: 'bad-1' }, { itemIdentifier: 'bad-2' }]);
  } finally {
    app.repo.incrementDailyStats = original;
  }
});
