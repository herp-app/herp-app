/**
 * Serialises async critical sections by key. WebDAV writes to an asset
 * field are read-modify-write on the host record's array (read fresh →
 * append/remove → write back). Clients fire these concurrently — Finder
 * uploads several dropped files at once — so two writes to the SAME
 * (record, field) would both read the old array and the last write would
 * clobber the other's link (lost update). Running them exclusively per key
 * makes each read see the previous write.
 *
 * In-process only: it guards races within ONE service instance, which is
 * the deployment model. Multiple WebDAV instances writing the same field
 * concurrently would need optimistic concurrency on the API instead.
 */
export default class KeyedMutex {
    private readonly _tails = new Map<string, Promise<void>>();

    public async runExclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
        const predecessor = this._tails.get(key) ?? Promise.resolve();

        let release!: () => void;
        const done = new Promise<void>((resolve) => {
            release = resolve;
        });
        // The next caller for this key waits on `done` (i.e. until we finish).
        const mine = predecessor.then(() => done);
        this._tails.set(key, mine);

        // Wait for our turn; a predecessor's failure must not block the queue.
        await predecessor.catch(() => undefined);
        try {
            return await task();
        } finally {
            release();
            // Drop the key once we are the last in line — keeps the map from
            // growing unbounded across many one-off records.
            if (this._tails.get(key) === mine) {
                this._tails.delete(key);
            }
        }
    }
}
