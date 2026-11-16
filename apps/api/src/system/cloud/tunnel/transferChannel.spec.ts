import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import WebSocket, { WebSocketServer } from 'ws';
import { CLOUD_TRANSFER_CHUNK_BYTES, CLOUD_TRANSFER_CLOSE, parseCloudTransferControl } from 'herp-types/cloud';
import CloudTransferChannel from './transferChannel.js';
import type { ICloudTransferChannelOptions } from './transferChannel.js';

/**
 * @file The core's end of a transfer socket against a stand-in relay: the request body arrives as a
 * stream up to its `end`, the answer leaves as head, chunks and `end` (after which the rest of a body
 * is dropped), and the channel stops a body
 * above its size, a silent socket, a frame out of place and a relay that breaks off.
 */

/** What the stand-in relay saw of the core's answer. */
interface IRelaySide {
    socket: WebSocket;
    texts: Array<string>;
    binary: Array<Buffer>;
    closeCode?: number;
    closed: Promise<number>;
}

function sha256(bytes: Buffer): string {
    return createHash('sha256').update(bytes).digest('hex');
}

function sendAsync(socket: WebSocket, data: Buffer | string): Promise<void> {
    return new Promise((resolve, reject) => {
        socket.send(data, (error) => (error ? reject(error) : resolve()));
    });
}

async function readAll(stream: Readable): Promise<Buffer> {
    const chunks: Array<Buffer> = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    }
    return Buffer.concat(chunks);
}

describe('CloudTransferChannel', () => {
    let server: WebSocketServer;
    let url: string;
    let relaySides: Array<IRelaySide>;
    let channels: Array<CloudTransferChannel>;

    beforeAll(async () => {
        server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
        await new Promise<void>((resolve) => server.once('listening', () => resolve()));
        url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    beforeEach(() => {
        relaySides = [];
        channels = [];
    });

    afterEach(() => {
        for (const channel of channels) {
            channel.abort();
        }
    });

    /** A connected pair: the stand-in relay's socket and the core's channel. */
    async function connect(options: Partial<ICloudTransferChannelOptions> = {}): Promise<{ relay: IRelaySide; channel: CloudTransferChannel }> {
        const accepted = new Promise<IRelaySide>((resolve) => {
            server.once('connection', (socket) => {
                const side: IRelaySide = { socket, texts: [], binary: [], closed: undefined as unknown as Promise<number> };
                side.closed = new Promise((done) => socket.once('close', (code) => {
                    side.closeCode = code;
                    done(code);
                }));
                socket.on('message', (data, isBinary) => {
                    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
                    if (isBinary) {
                        side.binary.push(bytes);
                    } else {
                        side.texts.push(bytes.toString('utf8'));
                    }
                });
                resolve(side);
            });
        });
        const socket = new WebSocket(url, { perMessageDeflate: false });
        await new Promise<void>((resolve, reject) => {
            socket.once('open', () => resolve());
            socket.once('error', reject);
        });
        const channel = new CloudTransferChannel(socket, { maxBytes: 8 * 1024 * 1024, maxSeconds: 60, idleTimeoutMs: 2_000, ...options });
        channels.push(channel);
        const relay = await accepted;
        relaySides.push(relay);
        return { relay, channel };
    }

    it('reads the request body up to its end', async () => {
        const { relay, channel } = await connect();
        const body = randomBytes(3 * CLOUD_TRANSFER_CHUNK_BYTES + 17);
        for (let offset = 0; offset < body.byteLength; offset += CLOUD_TRANSFER_CHUNK_BYTES) {
            await sendAsync(relay.socket, body.subarray(offset, offset + CLOUD_TRANSFER_CHUNK_BYTES));
        }
        await sendAsync(relay.socket, JSON.stringify({ type: 'end' }));
        const received = await readAll(channel.requestBody);
        expect(sha256(received)).toBe(sha256(body));
        expect(channel.bytesIn).toBe(body.byteLength);
    });

    it('sends the answer as head, chunks of at most 64 KiB and end', async () => {
        const { relay, channel } = await connect();
        await sendAsync(relay.socket, JSON.stringify({ type: 'end' }));
        const body = randomBytes(1024 * 1024 + 5);
        await channel.answer(206, { 'content-type': 'application/pdf', 'content-length': String(body.byteLength) }, Readable.from([body]));
        relay.socket.close(CLOUD_TRANSFER_CLOSE.done);
        await channel.closed;
        expect(parseCloudTransferControl(relay.texts[0])).toEqual({ type: 'head', status: 206, headers: { 'content-type': 'application/pdf', 'content-length': String(body.byteLength) } });
        expect(parseCloudTransferControl(relay.texts[1])).toEqual({ type: 'end' });
        expect(relay.binary.every((chunk) => chunk.byteLength <= CLOUD_TRANSFER_CHUNK_BYTES)).toBe(true);
        expect(sha256(Buffer.concat(relay.binary))).toBe(sha256(body));
        expect(channel.bytesOut).toBe(body.byteLength);
    });

    it('sends an answer without body as head and end', async () => {
        const { relay, channel } = await connect();
        await channel.answer(204, {}, undefined);
        relay.socket.close(CLOUD_TRANSFER_CLOSE.done);
        await channel.closed;
        expect(relay.texts.map((text) => parseCloudTransferControl(text)?.type)).toEqual(['head', 'end']);
        expect(relay.binary).toHaveLength(0);
    });

    it('stops a body above its size', async () => {
        const { relay, channel } = await connect({ maxBytes: 100 });
        const failed = readAll(channel.requestBody).then(() => 'ended', () => 'failed');
        await sendAsync(relay.socket, randomBytes(101));
        expect(await relay.closed).toBe(CLOUD_TRANSFER_CLOSE.tooLarge);
        expect(await failed).toBe('failed');
    });

    it('fails the request body when the relay breaks off', async () => {
        const { relay, channel } = await connect();
        const failed = readAll(channel.requestBody).then(() => 'ended', () => 'failed');
        await sendAsync(relay.socket, randomBytes(10));
        relay.socket.close(CLOUD_TRANSFER_CLOSE.aborted);
        expect(await failed).toBe('failed');
        expect(await channel.closed).toBe(CLOUD_TRANSFER_CLOSE.aborted);
    });

    it('closes a socket that stays silent', async () => {
        const { relay } = await connect({ idleTimeoutMs: 100 });
        expect(await relay.closed).toBe(CLOUD_TRANSFER_CLOSE.aborted);
    });

    it('closes on a frame out of place', async () => {
        const { relay } = await connect();
        await sendAsync(relay.socket, JSON.stringify({ type: 'head', status: 200, headers: {} }));
        expect(await relay.closed).toBe(CLOUD_TRANSFER_CLOSE.invalid);
    });

    it('drops the rest of the body once its answer has ended, and still reads the close', async () => {
        const { relay, channel } = await connect();
        // The route answers without reading: the relay is still sending a large body meanwhile.
        const sending = Promise.all(Array.from({ length: 256 }, () => sendAsync(relay.socket, randomBytes(CLOUD_TRANSFER_CHUNK_BYTES)))).catch(() => undefined);
        await channel.answer(401, { 'content-type': 'application/json' }, [Buffer.from('{}')]);
        const started = Date.now();
        relay.socket.close(CLOUD_TRANSFER_CLOSE.done);
        expect(await channel.closed).toBe(CLOUD_TRANSFER_CLOSE.done);
        expect(Date.now() - started).toBeLessThan(1_000);
        await sending;
    });

    it('pauses the socket while nobody reads the request body', async () => {
        const { relay, channel } = await connect();
        // Sent without waiting: once the core pauses, TCP holds the rest back, so the sends finish
        // only when the body is read.
        const sent = Promise.all([
            ...Array.from({ length: 64 }, () => sendAsync(relay.socket, randomBytes(CLOUD_TRANSFER_CHUNK_BYTES))),
            sendAsync(relay.socket, JSON.stringify({ type: 'end' })),
        ]);
        const deadline = Date.now() + 2_000;
        while (!channel.paused && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        expect(channel.paused).toBe(true);
        expect((await readAll(channel.requestBody)).byteLength).toBe(64 * CLOUD_TRANSFER_CHUNK_BYTES);
        await sent;
    });
});
