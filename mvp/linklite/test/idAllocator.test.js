import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IdAllocator } from '../src/idAllocator.js';
import { MemoryRepository } from '../src/repositories/memoryRepository.js';

test('hands out IDs from reserved blocks', async () => {
  const repo = new MemoryRepository();
  const alloc = new IdAllocator({ store: repo, blockSize: 3 });
  const ids = [];
  for (let i = 0; i < 7; i += 1) ids.push(await alloc.nextId());
  assert.deepEqual(ids, [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(alloc.blocksReserved, 3);
  assert.equal(repo.counters.get('links'), 9);
});

test('is safe under concurrency: unique IDs, minimal block reservations', async () => {
  const repo = new MemoryRepository();
  let calls = 0;
  const slowStore = {
    async reserveIdBlock(name, size) {
      calls += 1;
      await new Promise((r) => setTimeout(r, 5));
      return repo.reserveIdBlock(name, size);
    },
  };
  const alloc = new IdAllocator({ store: slowStore, blockSize: 1000 });
  const ids = await Promise.all(Array.from({ length: 2500 }, () => alloc.nextId()));
  assert.equal(new Set(ids).size, 2500);
  assert.equal(calls, 3);
});

test('two allocators (two servers) sharing one counter never overlap', async () => {
  const repo = new MemoryRepository();
  const a = new IdAllocator({ store: repo, blockSize: 10 });
  const b = new IdAllocator({ store: repo, blockSize: 10 });
  const ids = await Promise.all(Array.from({ length: 100 }, (_, i) => (i % 2 ? a : b).nextId()));
  assert.equal(new Set(ids).size, 100);
});

test('propagates store failures and recovers afterwards', async () => {
  let fail = true;
  const store = {
    async reserveIdBlock() {
      if (fail) throw new Error('db down');
      return 500;
    },
  };
  const alloc = new IdAllocator({ store, blockSize: 2 });
  await assert.rejects(alloc.nextId(), /db down/);
  fail = false;
  assert.equal(await alloc.nextId(), 500);
});

test('validates options', () => {
  assert.throws(() => new IdAllocator({ store: {} }), TypeError);
  assert.throws(() => new IdAllocator({ store: new MemoryRepository(), blockSize: 0 }), RangeError);
});
