// Verifies the DynamoDB repository's requests and error mapping with a fake
// SDK + client, so the test runs offline without @aws-sdk installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DynamoRepository, marshall, marshallItem, unmarshallItem } from '../src/repositories/dynamoRepository.js';

const commandNames = ['PutItemCommand', 'GetItemCommand', 'QueryCommand', 'UpdateItemCommand'];
const sdk = Object.fromEntries(
  commandNames.map((name) => [
    name,
    class {
      constructor(input) {
        this.name = name;
        this.input = input;
      }
    },
  ]),
);

function fakeClient(responder) {
  const sent = [];
  return {
    sent,
    async send(cmd) {
      sent.push(cmd);
      return responder(cmd, sent.length);
    },
  };
}

const tables = { links: 'linklite-test-links', idRanges: 'linklite-test-id-ranges', stats: 'linklite-test-stats' };

test('marshall / unmarshall round trip', () => {
  const item = { short_code: 'abc1234', redirect_type: 302, is_active: true, countries: { IN: 3 }, tags: ['a', 1], expires_at: null };
  const m = marshallItem(item);
  assert.deepEqual(m.short_code, { S: 'abc1234' });
  assert.deepEqual(m.redirect_type, { N: '302' });
  assert.deepEqual(m.is_active, { BOOL: true });
  assert.equal('expires_at' in m, false, 'null attributes are omitted (no TTL when no expiry)');
  const { expires_at, ...rest } = item;
  assert.deepEqual(unmarshallItem(m), rest);
  assert.deepEqual(marshall(null), { NULL: true });
});

test('createLink uses a conditional put and maps conflicts to 409', async () => {
  const client = fakeClient((cmd, n) => {
    if (n === 2) throw Object.assign(new Error('exists'), { name: 'ConditionalCheckFailedException' });
    return {};
  });
  const repo = new DynamoRepository({ tables, sdk, client });
  const link = { short_code: 'promo', long_url: 'https://example.com/', owner_id: 'u1', created_at: '2026-12-10T00:00:00.000Z', is_active: true };
  await repo.createLink(link);
  const put = client.sent[0];
  assert.equal(put.name, 'PutItemCommand');
  assert.equal(put.input.TableName, tables.links);
  assert.equal(put.input.ConditionExpression, 'attribute_not_exists(short_code)');
  await assert.rejects(repo.createLink(link), (err) => err.status === 409 && err.code === 'ALIAS_TAKEN');
});

test('reserveIdBlock does one atomic ADD and returns the block start', async () => {
  const client = fakeClient(() => ({ Attributes: { next_value: { N: '3000' } } }));
  const repo = new DynamoRepository({ tables, sdk, client });
  assert.equal(await repo.reserveIdBlock('links', 1000), 2000);
  const { input } = client.sent[0];
  assert.equal(input.TableName, tables.idRanges);
  assert.equal(input.UpdateExpression, 'ADD next_value :n');
  assert.deepEqual(input.ExpressionAttributeValues, { ':n': { N: '1000' } });
});

test('listLinksByOwner queries the owner GSI newest-first and pages with a cursor', async () => {
  const lastKey = { short_code: { S: 'k2' }, owner_id: { S: 'u1' }, created_at: { S: '2026-12-09T00:00:00Z' } };
  const client = fakeClient(() => ({ Items: [marshallItem({ short_code: 'k1', owner_id: 'u1', created_at: '2026-12-10T00:00:00Z' })], LastEvaluatedKey: lastKey }));
  const repo = new DynamoRepository({ tables, sdk, client });
  const page = await repo.listLinksByOwner('u1', { limit: 1 });
  assert.equal(page.items[0].short_code, 'k1');
  const q = client.sent[0].input;
  assert.equal(q.IndexName, 'owner_id-created_at-index');
  assert.equal(q.ScanIndexForward, false);
  await repo.listLinksByOwner('u1', { limit: 1, cursor: page.nextCursor });
  assert.deepEqual(client.sent[1].input.ExclusiveStartKey, lastKey);
  await assert.rejects(repo.listLinksByOwner('someone-else', { cursor: page.nextCursor }), (e) => e.code === 'INVALID_CURSOR');
});

test('incrementDailyStats initialises nested maps on the first click of the day', async () => {
  const client = fakeClient((cmd, n) => {
    if (n === 1) throw Object.assign(new Error('The document path provided in the update expression is invalid for update'), { name: 'ValidationException' });
    return {};
  });
  const repo = new DynamoRepository({ tables, sdk, client });
  await repo.incrementDailyStats({ short_code: 'abc1234', date: '2026-12-10', clicks: 3, countries: { IN: 2, US: 1 }, referrers: { direct: 3 } });
  assert.equal(client.sent.length, 3);
  assert.match(client.sent[0].input.UpdateExpression, /^ADD #clicks :clicks, #countries\.#c0 :c0, #countries\.#c1 :c1, #referrers\.#r0 :r0$/);
  assert.match(client.sent[1].input.UpdateExpression, /if_not_exists/);
  assert.deepEqual(client.sent[2].input, client.sent[0].input);
});

test('updateLink maps a missing item to 404', async () => {
  const client = fakeClient(() => {
    throw Object.assign(new Error('missing'), { name: 'ConditionalCheckFailedException' });
  });
  const repo = new DynamoRepository({ tables, sdk, client });
  await assert.rejects(repo.updateLink('nope', { is_active: false }), (e) => e.status === 404);
});
