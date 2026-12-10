import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateEvents, clickEvent, ClickQueue } from '../src/clickQueue.js';

test('clickEvent builds a link.clicked event', () => {
  const e = clickEvent({ shortCode: 'abc1234', at: new Date('2026-12-10T09:30:00Z'), country: 'in', referrer: 'News.Example.COM' });
  assert.equal(e.type, 'link.clicked');
  assert.equal(e.short_code, 'abc1234');
  assert.equal(e.ts, '2026-12-10T09:30:00.000Z');
  assert.equal(e.country, 'IN');
  assert.equal(e.referrer, 'news.example.com');
  assert.match(e.event_id, /^[0-9a-f-]{36}$/);
});

test('aggregateEvents groups by code and UTC day', () => {
  const events = [
    clickEvent({ shortCode: 'a', at: new Date('2026-12-10T01:00:00Z'), country: 'IN' }),
    clickEvent({ shortCode: 'a', at: new Date('2026-12-10T23:59:00Z'), country: 'US', referrer: 'x.example' }),
    clickEvent({ shortCode: 'a', at: new Date('2026-12-11T00:01:00Z'), country: 'IN' }),
    clickEvent({ shortCode: 'b', at: new Date('2026-12-10T05:00:00Z') }),
    { type: 'something.else' },
    null,
  ];
  const aggs = aggregateEvents(events);
  assert.equal(aggs.length, 3);
  const a10 = aggs.find((x) => x.short_code === 'a' && x.date === '2026-12-10');
  assert.equal(a10.clicks, 2);
  assert.deepEqual(a10.countries, { IN: 1, US: 1 });
  assert.deepEqual(a10.referrers, { direct: 1, 'x.example': 1 });
  assert.equal(aggs.find((x) => x.short_code === 'b').countries.UNKNOWN, 1);
});

test('ClickQueue batches events and flushes aggregates to the sink', async () => {
  const written = [];
  const q = new ClickQueue({ sink: async (agg) => written.push(agg), flushIntervalMs: 60_000 });
  const at = new Date('2026-12-10T10:00:00Z');
  for (let i = 0; i < 25; i += 1) await q.publish(clickEvent({ shortCode: 'abc1234', at, country: 'IN' }));
  assert.equal(written.length, 0, 'publishing must not write synchronously');
  await q.flush();
  assert.equal(written.length, 1);
  assert.equal(written[0].clicks, 25);
  await q.close();
});

test('failed writes are retried on the next flush, not lost', async () => {
  let fail = true;
  const written = [];
  const q = new ClickQueue({
    sink: async (agg) => {
      if (fail) throw new Error('db down');
      written.push(agg);
    },
    flushIntervalMs: 60_000,
  });
  await q.publish(clickEvent({ shortCode: 'abc1234' }));
  await q.flush();
  assert.equal(written.length, 0);
  fail = false;
  await q.publish(clickEvent({ shortCode: 'abc1234' }));
  await q.close();
  assert.equal(written.length, 1);
  assert.equal(written[0].clicks, 2);
});
