// File-backed repository for local development: the in-memory repository plus
// a JSON snapshot on disk, so links survive a restart. Every write is atomic
// (write a temp file, then rename) and writes are serialised.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MemoryRepository } from './memoryRepository.js';

export class FileRepository extends MemoryRepository {
  constructor(dataDir) {
    super();
    this.kind = 'file';
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'linklite-db.json');
    this.writeChain = Promise.resolve();
  }

  /** Open (or create) the data file. */
  static async open(dataDir) {
    const repo = new FileRepository(dataDir);
    await mkdir(dataDir, { recursive: true });
    try {
      const snapshot = JSON.parse(await readFile(repo.file, 'utf8'));
      for (const link of snapshot.links || []) repo.links.set(link.short_code, link);
      for (const [name, value] of Object.entries(snapshot.counters || {})) repo.counters.set(name, value);
      for (const row of snapshot.stats || []) repo.stats.set(`${row.short_code}|${row.date}`, row);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    return repo;
  }

  #snapshot() {
    return JSON.stringify(
      {
        version: 1,
        saved_at: new Date().toISOString(),
        counters: Object.fromEntries(this.counters),
        links: [...this.links.values()],
        stats: [...this.stats.values()],
      },
      null,
      2,
    );
  }

  /** Queue an atomic write of the current state and wait for it. */
  persist() {
    const job = this.writeChain.then(async () => {
      const tmp = `${this.file}.${process.pid}.tmp`;
      await writeFile(tmp, this.#snapshot(), 'utf8');
      await rename(tmp, this.file);
    });
    this.writeChain = job.catch(() => {});
    return job;
  }

  async createLink(link) {
    const result = await super.createLink(link);
    await this.persist();
    return result;
  }

  async updateLink(shortCode, patch) {
    const result = await super.updateLink(shortCode, patch);
    await this.persist();
    return result;
  }

  async reserveIdBlock(counterName, size) {
    // The counter must be on disk before any ID from the block is used,
    // otherwise a crash could hand out the same IDs twice after a restart.
    const start = await super.reserveIdBlock(counterName, size);
    await this.persist();
    return start;
  }

  async incrementDailyStats(delta) {
    await super.incrementDailyStats(delta);
    await this.persist();
  }

  async close() {
    await this.writeChain;
  }
}
