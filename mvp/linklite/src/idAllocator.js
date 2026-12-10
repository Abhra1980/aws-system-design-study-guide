// Counter-range ID allocator.
// Instead of asking the database for a new number on every request, each
// server (or Lambda instance) reserves a whole block - e.g. 1,000 IDs - with
// one atomic "add 1000" operation, then hands them out from memory.
// Unused IDs in a block are simply skipped if the instance stops; that is fine
// because the ID space (62^7) is enormous.

export class IdAllocator {
  /**
   * @param {object} opts
   * @param {{ reserveIdBlock(name: string, size: number): Promise<number> }} opts.store
   * @param {string} [opts.counterName='links']
   * @param {number} [opts.blockSize=1000]
   */
  constructor({ store, counterName = 'links', blockSize = 1000 }) {
    if (!store || typeof store.reserveIdBlock !== 'function') throw new TypeError('store.reserveIdBlock is required');
    if (!Number.isInteger(blockSize) || blockSize < 1) throw new RangeError('blockSize must be a positive integer');
    this.store = store;
    this.counterName = counterName;
    this.blockSize = blockSize;
    this.next = 0;
    this.end = 0; // exclusive; next === end means "block used up"
    this.refilling = null;
    this.blocksReserved = 0;
  }

  /** Returns the next unique numeric ID. Safe to call concurrently. */
  async nextId() {
    for (;;) {
      if (this.next < this.end) return this.next++;
      // Only one refill runs at a time; everyone else waits for it.
      if (!this.refilling) {
        this.refilling = this.store
          .reserveIdBlock(this.counterName, this.blockSize)
          .then((start) => {
            this.next = start;
            this.end = start + this.blockSize;
            this.blocksReserved += 1;
          })
          .finally(() => {
            this.refilling = null;
          });
      }
      await this.refilling;
    }
  }
}
