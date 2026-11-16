import type { AddressInfo } from 'node:net';
import WebSocket, { WebSocketServer } from 'ws';
import { CLOUD_TRANSFER_CHUNK_BYTES, cloudTransferPath, parseCloudTransferControl } from 'herp-types/cloud';
import type { CloudTransferControl } from 'herp-types/cloud';

/**
 * @file A stand-in for the relay's end of transfer sockets, for the core's transfer specs: a plain
 * WebSocket server on a free port that sends the request body the spec set, then `end`, and records
 * the core's answer (head, body chunks, end). It closes a socket once the answer has ended, as the
 * relay does. Nothing is checked here; the specs look at what it recorded.
 */

/** The relay's side of one transfer socket. */
export interface IStubTransferSide {
    /** The core's text frames, read as controls (undefined for one that is none). */
    controls: Array<CloudTransferControl | undefined>;
    /** The core's body chunks, in order. */
    body: Array<Buffer>;
    /** Resolves with the close code. */
    closed: Promise<number>;
}

function sendAsync(socket: WebSocket, data: Buffer | string): Promise<void> {
    return new Promise((resolve, reject) => {
        socket.send(data, (error) => (error ? reject(error) : resolve()));
    });
}

export class StubTransferRelay {
    /** The request body sent on every socket that connects from now on. */
    nextBody: Buffer = Buffer.alloc(0);
    readonly sides: Array<IStubTransferSide> = [];
    readonly dialled: Array<string> = [];

    private readonly _server: WebSocketServer;
    private _url = '';

    private constructor() {
        this._server = new WebSocketServer({ port: 0, host: '127.0.0.1', perMessageDeflate: false });
        this._server.on('connection', (socket) => this._attach(socket));
    }

    static async start(): Promise<StubTransferRelay> {
        const relay = new StubTransferRelay();
        await new Promise<void>((resolve) => relay._server.once('listening', () => resolve()));
        relay._url = `ws://127.0.0.1:${(relay._server.address() as AddressInfo).port}`;
        return relay;
    }

    /** Dials the transfer socket of `id`, as the core's tunnel does (without a token). */
    readonly dial = (id: string): Promise<WebSocket> => {
        this.dialled.push(id);
        const socket = new WebSocket(`${this._url}${cloudTransferPath(id)}`, { perMessageDeflate: false });
        return new Promise((resolve, reject) => {
            socket.once('open', () => resolve(socket));
            socket.once('error', reject);
        });
    };

    /** The answer body the core sent on the newest socket, once that socket has closed. */
    async lastAnswer(): Promise<{ head: CloudTransferControl | undefined; body: Buffer; ended: boolean }> {
        const side = this.sides.at(-1);
        if (side === undefined) {
            throw new Error('No transfer socket connected.');
        }
        await side.closed;
        return { head: side.controls[0], body: Buffer.concat(side.body), ended: side.controls.at(-1)?.type === 'end' };
    }

    async close(): Promise<void> {
        for (const client of this._server.clients) {
            client.terminate();
        }
        await new Promise<void>((resolve) => this._server.close(() => resolve()));
    }

    private _attach(socket: WebSocket): void {
        const side: IStubTransferSide = { controls: [], body: [], closed: new Promise((resolve) => socket.once('close', (code) => resolve(code))) };
        this.sides.push(side);
        socket.on('message', (data, isBinary) => {
            const bytes = data as Buffer;
            if (isBinary) {
                side.body.push(bytes);
                return;
            }
            const control = parseCloudTransferControl(bytes.toString('utf8'));
            side.controls.push(control);
            if (control?.type === 'end') {
                socket.close(1000);
            }
        });
        const body = this.nextBody;
        void (async () => {
            for (let offset = 0; offset < body.byteLength; offset += CLOUD_TRANSFER_CHUNK_BYTES) {
                await sendAsync(socket, body.subarray(offset, offset + CLOUD_TRANSFER_CHUNK_BYTES));
            }
            await sendAsync(socket, JSON.stringify({ type: 'end' }));
        })().catch(() => undefined);
    }
}
