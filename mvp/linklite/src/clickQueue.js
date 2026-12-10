// Click analytics are processed asynchronously so a redirect never waits for
// statistics to be written.
//
//   redirect  --publish(event)-->  queue  --batch-->  aggregator  -->  link_daily_stats
//
// Locally the "queue" is this in-process buffer. On AWS the same event shape is
// sent to SQS (SqsClickPublisher) and the click-aggregator Lambda reuses
// aggregateEvents() to turn a batch of messages into a few counter updates.
import { randomUUID } from 'node:crypto';

/** Build a `link.clicked` event. */
export function clickEvent({ shortCode, at = new Date(), country, referrer }) {
  return {
    type: 'link.clicked',
    event_id: randomUUID(),
    short_code: shortCode,
    ts: at.toISOString(),
    country: (country || 'unknown').toString().slice(0, 8).toUpperCase(),
    referrer: (referrer || 'direct').toString().slice(0, 253).toLowerCase(),
  };
}

const keyOf = (code, date) => `${code}|${date}`;

/** Merge one delta into an aggregate map in place. */
export function mergeAggregate(map, { short_code, date, clicks, countries = {}, referrers = {} }) {
  const k = keyOf(short_code, date);
  const agg = map.get(k) || { short_code, date, clicks: 0, countries: {}, referrers: {} };
  agg.clicks += clicks;
  for (const [c, n] of Object.entries(countries)) agg.countries[c] = (agg.countries[c] || 0) + n;
  for (const [r, n] of Object.entries(referrers)) agg.referrers[r] = (agg.referrers[r] || 0) + n;
  map.set(k, agg);
  return map;
}

/**
 * Turn many click events into one aggregate per (short_code, UTC date).
 * @param {Array<{short_code: string, ts: string, country?: string, referrer?: string}>} events
 */
export function aggregateEvents(events) {
  const map = new Map();
  for (const e of events) {
    if (!e || e.type !== 'link.clicked' || typeof e.short_code !== 'string' || typeof e.ts !== 'string') continue;
    mergeAggregate(map, {
      short_code: e.short_code,
      date: e.ts.slice(0, 10),
      clicks: 1,
      countries: { [e.country || 'UNKNOWN']: 1 },
      referrers: { [e.referrer || 'direct']: 1 },
    });
  }
  return [...map.values()];
}

/**
 * In-process queue: publish() is instant and never throws; a timer flushes
 * aggregated counts to the sink in the background.
 */
export class ClickQueue {
  /**
   * @param {object} opts
   * @param {(aggregate: object) => Promise<void>} opts.sink  writes one aggregate
   * @param {number} [opts.flushIntervalMs=1000]
   * @param {(msg: string, err: unknown) => void} [opts.onError]
   */
  constructor({ sink, flushIntervalMs = 1000, onError = () => {} }) {
    this.sink = sink;
    this.onError = onError;
    this.pending = new Map();
    this.flushing = null;
    this.published = 0;
    this.timer = setInterval(() => this.flush().catch(() => {}), flushIntervalMs);
    this.timer.unref?.();
  }

  async publish(event) {
    try {
      const [agg] = aggregateEvents([event]);
      if (agg) mergeAggregate(this.pending, agg);
      this.published += 1;
    } catch (err) {
      this.onError('click publish failed', err);
    }
  }

  /** Write everything buffered so far. Failed aggregates are kept for the next flush. */
  async flush() {
    if (this.flushing) await this.flushing;
    if (this.pending.size === 0) return;
    const batch = [...this.pending.values()];
    this.pending = new Map();
    this.flushing = (async () => {
      for (const agg of batch) {
        try {
          await this.sink(agg);
        } catch (err) {
          mergeAggregate(this.pending, agg);
          this.onError('click aggregate write failed', err);
        }
      }
    })();
    try {
      await this.flushing;
    } finally {
      this.flushing = null;
    }
  }

  async close() {
    clearInterval(this.timer);
    await this.flush();
  }
}

/** Publishes click events to Amazon SQS (used on AWS when CLICK_QUEUE_URL is set). */
export class SqsClickPublisher {
  constructor({ queueUrl, region, client, onError = () => {} }) {
    this.queueUrl = queueUrl;
    this.region = region;
    this.client = client || null;
    this.onError = onError;
    this.sdk = null;
  }

  async #init() {
    if (!this.sdk) this.sdk = await import('@aws-sdk/client-sqs');
    if (!this.client) this.client = new this.sdk.SQSClient({ region: this.region });
  }

  async publish(event) {
    try {
      await this.#init();
      await this.client.send(new this.sdk.SendMessageCommand({ QueueUrl: this.queueUrl, MessageBody: JSON.stringify(event) }));
    } catch (err) {
      // Analytics must never break a redirect.
      this.onError('click publish to SQS failed', err);
    }
  }

  async flush() {}

  async close() {}
}
