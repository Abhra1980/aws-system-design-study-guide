// Amazon DynamoDB repository (used on AWS Lambda).
//
// Uses only @aws-sdk/client-dynamodb, which the Lambda Node.js 20 runtime
// already ships - so the deployment package has zero bundled dependencies.
// Tables (see docs/_canonical-reference.md, section 3):
//   links             PK short_code                 GSI owner_id-created_at-index
//   id_ranges         PK counter_name               next_value (atomic ADD)
//   link_daily_stats  PK short_code, SK date        clicks, countries, referrers
import { AppError } from '../errors.js';
import { decodeCursor, encodeCursor } from './memoryRepository.js';

// ---------- minimal marshalling (S, N, BOOL, M, L, NULL) ----------

export function marshall(value) {
  if (value === null || value === undefined) return { NULL: true };
  switch (typeof value) {
    case 'string':
      return { S: value };
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('Cannot store a non-finite number');
      return { N: String(value) };
    case 'boolean':
      return { BOOL: value };
    case 'object':
      if (Array.isArray(value)) return { L: value.map(marshall) };
      return { M: marshallItem(value) };
    default:
      throw new TypeError(`Unsupported type: ${typeof value}`);
  }
}

/** Marshall a plain object. null/undefined attributes are omitted (e.g. no expiry => no TTL attribute). */
export function marshallItem(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    out[k] = marshall(v);
  }
  return out;
}

export function unmarshall(av) {
  if ('S' in av) return av.S;
  if ('N' in av) return Number(av.N);
  if ('BOOL' in av) return av.BOOL;
  if ('NULL' in av) return null;
  if ('M' in av) return unmarshallItem(av.M);
  if ('L' in av) return av.L.map(unmarshall);
  throw new TypeError(`Unsupported attribute value: ${JSON.stringify(av)}`);
}

export function unmarshallItem(item) {
  const out = {};
  for (const [k, v] of Object.entries(item || {})) out[k] = unmarshall(v);
  return out;
}

const OWNER_INDEX = 'owner_id-created_at-index';

export class DynamoRepository {
  /**
   * @param {object} opts
   * @param {{links: string, idRanges: string, stats: string}} opts.tables
   * @param {object} opts.sdk     the @aws-sdk/client-dynamodb module (injectable for tests)
   * @param {object} opts.client  a DynamoDBClient (injectable for tests)
   */
  constructor({ tables, sdk, client }) {
    this.kind = 'dynamodb';
    this.tables = tables;
    this.sdk = sdk;
    this.client = client;
  }

  static async create({ tables, region }) {
    const sdk = await import('@aws-sdk/client-dynamodb');
    return new DynamoRepository({ tables, sdk, client: new sdk.DynamoDBClient({ region }) });
  }

  #send(name, input) {
    return this.client.send(new this.sdk[name](input));
  }

  async createLink(link) {
    try {
      await this.#send('PutItemCommand', {
        TableName: this.tables.links,
        Item: marshallItem(link),
        ConditionExpression: 'attribute_not_exists(short_code)',
      });
    } catch (err) {
      if (err?.name === 'ConditionalCheckFailedException') {
        throw new AppError(409, 'ALIAS_TAKEN', `The short code "${link.short_code}" is already taken`);
      }
      throw err;
    }
    return { ...link };
  }

  async getLink(shortCode) {
    const res = await this.#send('GetItemCommand', {
      TableName: this.tables.links,
      Key: { short_code: { S: shortCode } },
    });
    return res.Item ? unmarshallItem(res.Item) : null;
  }

  async listLinksByOwner(ownerId, { limit = 20, cursor = null } = {}) {
    let exclusiveStartKey;
    const after = decodeCursor(cursor);
    if (after) {
      const ok = ['short_code', 'created_at', 'owner_id'].every((k) => typeof after[k] === 'string');
      if (!ok || after.owner_id !== ownerId) throw new AppError(400, 'INVALID_CURSOR', 'cursor is not valid');
      exclusiveStartKey = marshallItem({ short_code: after.short_code, created_at: after.created_at, owner_id: after.owner_id });
    }
    const res = await this.#send('QueryCommand', {
      TableName: this.tables.links,
      IndexName: OWNER_INDEX,
      KeyConditionExpression: 'owner_id = :o',
      ExpressionAttributeValues: { ':o': { S: ownerId } },
      ScanIndexForward: false, // newest first
      Limit: limit,
      ExclusiveStartKey: exclusiveStartKey,
    });
    return {
      items: (res.Items || []).map(unmarshallItem),
      nextCursor: res.LastEvaluatedKey ? encodeCursor(unmarshallItem(res.LastEvaluatedKey)) : null,
    };
  }

  async updateLink(shortCode, patch) {
    const entries = Object.entries(patch);
    if (entries.length === 0) return this.getLink(shortCode);
    const names = {};
    const values = {};
    const sets = entries.map(([k, v], i) => {
      names[`#k${i}`] = k;
      values[`:v${i}`] = marshall(v);
      return `#k${i} = :v${i}`;
    });
    try {
      const res = await this.#send('UpdateItemCommand', {
        TableName: this.tables.links,
        Key: { short_code: { S: shortCode } },
        UpdateExpression: `SET ${sets.join(', ')}`,
        ConditionExpression: 'attribute_exists(short_code)',
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
        ReturnValues: 'ALL_NEW',
      });
      return unmarshallItem(res.Attributes);
    } catch (err) {
      if (err?.name === 'ConditionalCheckFailedException') throw new AppError(404, 'NOT_FOUND', 'Link not found');
      throw err;
    }
  }

  /** One atomic ADD reserves a whole block of IDs. */
  async reserveIdBlock(counterName, size) {
    const res = await this.#send('UpdateItemCommand', {
      TableName: this.tables.idRanges,
      Key: { counter_name: { S: counterName } },
      UpdateExpression: 'ADD next_value :n',
      ExpressionAttributeValues: { ':n': { N: String(size) } },
      ReturnValues: 'UPDATED_NEW',
    });
    return Number(res.Attributes.next_value.N) - size;
  }

  async incrementDailyStats({ short_code, date, clicks, countries = {}, referrers = {} }) {
    const names = { '#clicks': 'clicks', '#countries': 'countries', '#referrers': 'referrers' };
    const values = { ':clicks': { N: String(clicks) } };
    const adds = ['#clicks :clicks'];
    Object.entries(countries).forEach(([c, n], i) => {
      names[`#c${i}`] = c;
      values[`:c${i}`] = { N: String(n) };
      adds.push(`#countries.#c${i} :c${i}`);
    });
    Object.entries(referrers).forEach(([r, n], i) => {
      names[`#r${i}`] = r;
      values[`:r${i}`] = { N: String(n) };
      adds.push(`#referrers.#r${i} :r${i}`);
    });
    const key = { short_code: { S: short_code }, date: { S: date } };
    const add = () =>
      this.#send('UpdateItemCommand', {
        TableName: this.tables.stats,
        Key: key,
        UpdateExpression: `ADD ${adds.join(', ')}`,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
      });
    try {
      await add();
    } catch (err) {
      // First click of the day: the nested maps don't exist yet. Create them, then retry.
      if (err?.name !== 'ValidationException') throw err;
      await this.#send('UpdateItemCommand', {
        TableName: this.tables.stats,
        Key: key,
        UpdateExpression: 'SET #countries = if_not_exists(#countries, :empty), #referrers = if_not_exists(#referrers, :empty)',
        ExpressionAttributeNames: { '#countries': 'countries', '#referrers': 'referrers' },
        ExpressionAttributeValues: { ':empty': { M: {} } },
      });
      await add();
    }
  }

  async getDailyStats(shortCode, from, to) {
    const rows = [];
    let startKey;
    do {
      const res = await this.#send('QueryCommand', {
        TableName: this.tables.stats,
        KeyConditionExpression: 'short_code = :s AND #d BETWEEN :f AND :t',
        ExpressionAttributeNames: { '#d': 'date' },
        ExpressionAttributeValues: { ':s': { S: shortCode }, ':f': { S: from }, ':t': { S: to } },
        ExclusiveStartKey: startKey,
      });
      rows.push(...(res.Items || []).map(unmarshallItem));
      startKey = res.LastEvaluatedKey;
    } while (startKey);
    return rows.map((r) => ({ short_code: r.short_code, date: r.date, clicks: r.clicks || 0, countries: r.countries || {}, referrers: r.referrers || {} }));
  }

  async close() {
    this.client?.destroy?.();
  }
}
