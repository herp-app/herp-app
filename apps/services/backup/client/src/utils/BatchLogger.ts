import BackupJob from "../BackupJob";

/**
 * Buffers log lines and flushes them in batches to the job's append-only log
 * endpoint. Sends are serialised through a promise chain so nothing is dropped
 * while a previous flush is in flight (the old implementation discarded lines
 * during an in-flight update).
 */
export default class BatchLogger {
    private _buffer: string[] = [];
    private _chain: Promise<void> = Promise.resolve();

    constructor(private _job: BackupJob, private _batchSize = 10) {}

    /** Arrow so it can be passed directly as an onData callback. */
    public log = (data: string): void => {
        this._buffer.push(data);
        if (this._buffer.length >= this._batchSize) {
            void this._flush();
        }
    };

    private _flush(): Promise<void> {
        if (this._buffer.length === 0) return this._chain;
        const chunk = this._buffer.join("\n");
        this._buffer = [];
        this._chain = this._chain.then(() => this._job.log(chunk));
        return this._chain;
    }

    public finish(): Promise<void> {
        return this._flush();
    }
}
