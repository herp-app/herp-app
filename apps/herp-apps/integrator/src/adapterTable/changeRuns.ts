/**
 * @file Runs the change events of the source one record at a time. A new source record reports
 * several changes in a row (created, saved, printed) and often in more than one table (a view and
 * its base table). Run side by side, each run would find no record in herp yet and create one, so
 * the runs of one record (the lock key: target entity and source id) go one after another. An
 * event of a row whose run has not started yet is dropped, that run reads the newest row anyway.
 * An event that comes in while the row runs brings exactly one more run.
 */
export default class ChangeRuns {
    /** The last scheduled run of each record; the next one starts when it is settled. */
    private readonly _tails = new Map<string, Promise<void>>();
    /** The rows (dedupe keys) with a run that is scheduled but has not started yet. */
    private readonly _waiting = new Set<string>();

    /**
     * Schedule the run of one source row. `lockKey` names the record the row writes, `dedupeKey`
     * the row itself. Returns the run, or undefined when a run of this row is already waiting.
     */
    public schedule(lockKey: string, dedupeKey: string, task: () => Promise<void>): Promise<void> | undefined {
        if (this._waiting.has(dedupeKey)) return undefined;
        this._waiting.add(dedupeKey);
        const previous = this._tails.get(lockKey) ?? Promise.resolve();
        const run = previous.then(async () => {
            this._waiting.delete(dedupeKey);
            await task();
        });
        const tail = run.catch(() => undefined);
        this._tails.set(lockKey, tail);
        void tail.then(() => {
            if (this._tails.get(lockKey) === tail) this._tails.delete(lockKey);
        });
        return run;
    }
}
