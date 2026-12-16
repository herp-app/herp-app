import { Readable } from 'node:stream';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import Fastify from 'fastify';
import { CLOUD_TUNNEL_LIMITS } from 'herp-core/cloud';
import type { ICloudErrorBody } from 'herp-core/cloud';
import { cloudResponseHeaders, readCloudResponse } from './responseMapper.js';

/**
 * @file Spec of the mapping from a route's response to the answer sent through the tunnel.
 */

const ID = '5f0c6a5e-6a39-4d43-8d4a-2a8e7d3b9a10';
const LIMIT = 1024;

function errorOf(body: Uint8Array | undefined): ICloudErrorBody {
    return JSON.parse(Buffer.from(body ?? new Uint8Array()).toString('utf8')) as ICloudErrorBody;
}

/** Resolves once the injected response has closed: the route is done with it. */
function closed(response: LightMyRequestResponse): Promise<void> {
    return response.raw.res.destroyed ? Promise.resolve() : new Promise((resolve) => response.raw.res.once('close', () => resolve()));
}

/**
 * What travels back of a route's answer: the allowlisted headers as plain strings, the body up to
 * the limit, and in place of anything the relay could not carry a refusal of the core's own.
 */
describe('responseMapper', () => {
    let app: FastifyInstance;
    let streamed: { read: number; destroyed: boolean };

    beforeAll(async () => {
        app = Fastify();
        app.get('/json', async (_request, reply) => {
            reply.header('set-cookie', 'session=secret');
            reply.header('cache-control', 'no-store');
            reply.header('etag', '"1"');
            reply.header('x-powered-by', 'herp');
            reply.header('access-control-allow-origin', '*');
            reply.header('content-disposition', 'attachment; filename="résumé.pdf"');
            reply.header('retry-after', 5);
            reply.header('location', '/api/content/his/order/1');
            return { a: 1 };
        });
        app.get('/twice', async (_request, reply) => {
            reply.header('cache-control', ['no-store', 'private']);
            return 'ok';
        });
        app.get('/limit', async (_request, reply) => reply.type('application/octet-stream').send(Buffer.alloc(LIMIT, 1)));
        app.get('/big', async (_request, reply) => reply.type('application/octet-stream').send(Buffer.alloc(LIMIT + 1, 1)));
        app.get('/big-stream', async (_request, reply) => {
            const source = new Readable({
                read() {
                    streamed.read++;
                    this.push(Buffer.alloc(256, 2));
                },
                destroy(error, callback) {
                    streamed.destroyed = true;
                    callback(error);
                },
            });
            return reply.type('application/octet-stream').send(source);
        });
        app.delete('/gone', async (_request, reply) => reply.code(204).send());
        app.get('/not-modified', async (_request, reply) => reply.code(304).send('stale'));
        app.get('/encoded', async (_request, reply) => reply.header('content-encoding', 'gzip').type('application/json').send(Buffer.from([0x1f, 0x8b])));
        app.get('/identity', async (_request, reply) => reply.header('content-encoding', 'Identity').send('plain'));
        await app.ready();
    });

    beforeEach(() => {
        streamed = { read: 0, destroyed: false };
    });

    afterAll(async () => {
        await app.close();
    });

    const inject = (method: 'GET' | 'DELETE', url: string) => app.inject({ method, url, payloadAsStream: true });

    it('carries the status, the body and the allowlisted headers', async () => {
        const response = await inject('GET', '/json');
        const mapped = await readCloudResponse(response, ID, LIMIT);
        expect(mapped.outcome).toBe('answered');
        expect(mapped.routeStatus).toBe(200);
        expect(mapped.response).toEqual({
            id: ID,
            status: 200,
            headers: {
                'cache-control': 'no-store',
                'content-disposition': 'attachment; filename="résumé.pdf"',
                'content-type': 'application/json; charset=utf-8',
                etag: '"1"',
                location: '/api/content/his/order/1',
                'retry-after': '5',
            },
            body: Buffer.from('{"a":1}'),
        });
        await closed(response);
    });

    it('drops a header set twice', async () => {
        const mapped = await readCloudResponse(await inject('GET', '/twice'), ID, LIMIT);
        expect(mapped.response.headers['cache-control']).toBeUndefined();
    });

    it('carries a body of exactly the limit, and refuses one byte more with response-too-large', async () => {
        const atLimit = await readCloudResponse(await inject('GET', '/limit'), ID, LIMIT);
        expect(atLimit.outcome).toBe('answered');
        expect(atLimit.response.body?.byteLength).toBe(LIMIT);

        const response = await inject('GET', '/big');
        const tooLarge = await readCloudResponse(response, ID, LIMIT);
        expect(tooLarge.outcome).toBe('too-large');
        expect(tooLarge.routeStatus).toBe(200);
        expect(tooLarge.response.status).toBe(502);
        expect(tooLarge.response.headers).toEqual({ 'content-type': 'application/json; charset=utf-8' });
        expect(errorOf(tooLarge.response.body).code).toBe('response-too-large');
        await closed(response);
    });

    it('stops reading an endless stream at the limit, and the route lets go of its source', async () => {
        const response = await inject('GET', '/big-stream');
        const mapped = await readCloudResponse(response, ID, LIMIT);
        expect(mapped.outcome).toBe('too-large');
        await closed(response);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(streamed.destroyed).toBe(true);
        const readOnceDestroyed = streamed.read;
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(streamed.read).toBe(readOnceDestroyed);
    });

    it('sends no body with 204 and 304', async () => {
        const gone = await readCloudResponse(await inject('DELETE', '/gone'), ID, LIMIT);
        expect(gone.response).toEqual({ id: ID, status: 204, headers: {} });
        const notModified = await readCloudResponse(await inject('GET', '/not-modified'), ID, LIMIT);
        expect(notModified.response.status).toBe(304);
        expect(notModified.response.body).toBeUndefined();
    });

    it('refuses an encoded body, which the consumer could not decode, and passes identity', async () => {
        const encoded = await readCloudResponse(await inject('GET', '/encoded'), ID, LIMIT);
        expect(encoded.outcome).toBe('refused');
        expect(encoded.response.status).toBe(502);
        expect(errorOf(encoded.response.body).code).toBe('instance-error');

        const identity = await readCloudResponse(await inject('GET', '/identity'), ID, LIMIT);
        expect(identity.outcome).toBe('answered');
        expect(Buffer.from(identity.response.body ?? new Uint8Array()).toString()).toBe('plain');
    });

    describe('cloudResponseHeaders', () => {
        it('keeps strings and numbers of the allowlist, drops lists and values outside Node\'s grammar', () => {
            expect(cloudResponseHeaders({
                'content-type': 'text/plain',
                'retry-after': 1,
                'cache-control': ['a', 'b'],
                etag: '"€"',
                location: '/a\r\nset-cookie: x',
                'content-disposition': 'inline;\tfilename="a.pdf"',
                'set-cookie': 'a=b',
                'x-request-id': 'x',
            })).toEqual({ 'content-type': 'text/plain', 'retry-after': '1', 'content-disposition': 'inline;\tfilename="a.pdf"' });
        });

        it('keeps the headers within 16 KiB, dropping one that would cross it', () => {
            const kept = cloudResponseHeaders({
                'cache-control': 'a'.repeat(CLOUD_TUNNEL_LIMITS.maxHeaderBytes - 100),
                'content-disposition': 'b'.repeat(200),
                'content-type': 'text/plain',
            });
            expect(Object.keys(kept).sort()).toEqual(['cache-control', 'content-type']);
        });
    });
});
