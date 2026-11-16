import { Readable } from 'node:stream';
import type WebSocket from 'ws';
import { CLOUD_TRANSFER_CHUNK_BYTES, CLOUD_TRANSFER_CLOSE, parseCloudTransferControl } from 'herp-types/cloud';
import type { CloudTransferResponseHeader } from 'herp-types/cloud';

/**
 * @file The core's end of one transfer socket (herp-types `cloud/transfer.ts`): the relay's frames
 * become the request body stream the route reads, and the route's answer goes back as head, chunks
 * and `end`. Neither side is buffered whole: the socket pauses while the route does not read, and
 * each chunk of the answer leaves only after the one before has.
 */

export interface ICloudTransferChannelOptions {
    /** The largest request body; above it the channel closes with `tooLarge`. */
    maxBytes: number;
    /** The longest the transfer may take. */
    maxSeconds: number;
    /** A transfer that moves no byte this long is aborted. */
    idleTimeoutMs: number;
}

function toBuffer(data: WebSocket.RawData): Buffer {
    if (Buffer.isBuffer(data)) {
        return data;
    }
    return Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data);
}

/**
 * One transfer socket from the core's side. `requestBody` ends at the relay's `end` and fails when
 * the socket closes before it, when the body passes `maxBytes`, or when a timer runs out. `answer`
 * sends the route's answer. `closed` resolves with the close code, whichever side closed.
 */
class CloudTransferChannel {
    public readonly requestBody: Readable;
    public readonly closed: Promise<number>;

    private readonly _socket: WebSocket;
    private readonly _options: ICloudTransferChannelOptions;
    private _bytesIn = 0;
    private _bytesOut = 0;
    private _requestEnded = false;
    private _answered = false;
    private _paused = false;
    private _idle?: NodeJS.Timeout;
    private readonly _total: NodeJS.Timeout;

    constructor(socket: WebSocket, options: ICloudTransferChannelOptions) {
        this._socket = socket;
        this._options = options;
        this.requestBody = new Readable({ read: () => this._resume() });
        // A route that never reads its body would leave an error without a listener.
        this.requestBody.on('error', () => undefined);
        this._touch();
        this._total = setTimeout(() => this._close(CLOUD_TRANSFER_CLOSE.aborted, 'The transfer took longer than allowed.'), options.maxSeconds * 1000);
        this._total.unref();
        this.closed = new Promise((resolve) => {
            socket.once('close', (code: number) => {
                clearTimeout(this._idle);
                clearTimeout(this._total);
                if (!this._requestEnded) {
                    this.requestBody.destroy(new Error(`The transfer socket closed (${code}) before the request body ended.`));
                }
                resolve(code);
            });
        });
        socket.on('error', () => undefined);
        socket.on('message', (data: WebSocket.RawData, isBinary: boolean) => this._onMessage(toBuffer(data), isBinary));
    }

    /** Request body bytes that arrived. */
    public get bytesIn(): number {
        return this._bytesIn;
    }

    /** Answer body bytes that left. */
    public get bytesOut(): number {
        return this._bytesOut;
    }

    /** Whether the socket waits for the route to read on. */
    public get paused(): boolean {
        return this._paused;
    }

    /**
     * Sends the answer: the head, the body in chunks of at most `CLOUD_TRANSFER_CHUNK_BYTES`, each
     * after the one before has left, and `end`. Rejects when the socket closes on the way.
     */
    public async answer(status: number, headers: Partial<Record<CloudTransferResponseHeader, string>>, body: AsyncIterable<Buffer | Uint8Array | string> | Iterable<Buffer | Uint8Array | string> | undefined): Promise<void> {
        await this._send(JSON.stringify({ type: 'head', status, headers }));
        if (body !== undefined) {
            for await (const raw of body) {
                const chunk = typeof raw === 'string' ? Buffer.from(raw) : Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
                for (let offset = 0; offset < chunk.byteLength; offset += CLOUD_TRANSFER_CHUNK_BYTES) {
                    const part = chunk.subarray(offset, offset + CLOUD_TRANSFER_CHUNK_BYTES);
                    await this._send(part);
                    this._bytesOut += part.byteLength;
                    this._touch();
                }
            }
        }
        await this._send(JSON.stringify({ type: 'end' }));
        // A route may answer before it read the whole body (a refusal): what still comes is dropped,
        // and the socket reads on, so it sees the relay's close.
        this._answered = true;
        this._resume();
    }

    /** Gives the transfer up: the relay cuts the consumer's answer short. */
    public abort(): void {
        this._close(CLOUD_TRANSFER_CLOSE.aborted, 'The transfer was given up.');
    }

    private _onMessage(data: Buffer, isBinary: boolean): void {
        this._touch();
        if (this._answered) {
            return;
        }
        if (isBinary) {
            if (this._requestEnded) {
                this._close(CLOUD_TRANSFER_CLOSE.invalid, 'The relay sent body bytes after the end.');
                return;
            }
            this._bytesIn += data.byteLength;
            if (this._bytesIn > this._options.maxBytes) {
                this._close(CLOUD_TRANSFER_CLOSE.tooLarge, `The request body exceeds ${this._options.maxBytes} bytes.`);
                return;
            }
            if (!this.requestBody.push(data) && !this._paused) {
                this._paused = true;
                this._socket.pause();
            }
            return;
        }
        const control = parseCloudTransferControl(data.toString('utf8'));
        if (control?.type !== 'end' || this._requestEnded) {
            this._close(CLOUD_TRANSFER_CLOSE.invalid, 'The relay sent a frame the transfer does not expect.');
            return;
        }
        this._requestEnded = true;
        this.requestBody.push(null);
        // No more body frames come, but the socket must go on reading: a paused socket would never
        // see the relay's close frame.
        this._resume();
    }

    private _resume(): void {
        if (this._paused) {
            this._paused = false;
            this._socket.resume();
        }
    }

    private _send(data: Buffer | string): Promise<void> {
        return new Promise((resolve, reject) => {
            if (this._socket.readyState !== this._socket.OPEN) {
                reject(new Error('The transfer socket is closed.'));
                return;
            }
            this._socket.send(data, (error) => (error ? reject(error) : resolve()));
        });
    }

    private _touch(): void {
        clearTimeout(this._idle);
        this._idle = setTimeout(() => this._close(CLOUD_TRANSFER_CLOSE.aborted, 'The transfer moved no bytes for too long.'), this._options.idleTimeoutMs);
        this._idle.unref();
    }

    private _close(code: number, reason: string): void {
        if (!this._requestEnded) {
            this._requestEnded = true;
            this.requestBody.destroy(new Error(reason));
        }
        this._resume();
        if (this._socket.readyState === this._socket.OPEN || this._socket.readyState === this._socket.CONNECTING) {
            this._socket.close(code);
        }
    }
}

export default CloudTransferChannel;
