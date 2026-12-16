import { CLOUD_METHODS, CLOUD_TUNNEL_LIMITS } from 'herp-core/cloud';
import type { CloudErrorCode, ICloudRequest } from 'herp-core/cloud';
import { cloudEnvelopeIdOf, isWhatwgTarget, parseCloudRequest, utf8ByteLength } from './envelopeParser.js';
import { CloudTunnelError } from './tunnelErrors.js';

/**
 * @file Spec of the parser for request envelopes that arrive through the tunnel.
 */

const ID = '5f0c6a5e-6a39-4d43-8d4a-2a8e7d3b9a10';
const AUTH = 'Bearer 0123456789abcdef01234567.secret';

function envelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { id: ID, method: 'GET', path: '/api/contents', headers: { authorization: AUTH }, ...overrides };
}

function refusal(result: ICloudRequest | CloudTunnelError): CloudErrorCode | undefined {
    return result instanceof CloudTunnelError ? result.code : undefined;
}

function parsed(result: ICloudRequest | CloudTunnelError): ICloudRequest {
    if (result instanceof CloudTunnelError) {
        throw result;
    }
    return result;
}

/**
 * The core's envelope validators, against the cases the envelope's contract (`ICloudRequest`,
 * `CLOUD_TUNNEL_LIMITS`) is about: byte lengths, WHATWG targets, header values and the limits.
 * The socket request differs from the relay's HTTP post (`CloudEnvelopePost`) in three places, each
 * kept on purpose: the body is bytes, not a JSON string; a header the core does not know is
 * dropped, not refused (a newer relay may know more); and a missing `authorization` is the Bearer
 * bridge's to refuse (`bearer-invalid`), not the parser's.
 */
describe('envelopeParser', () => {

    describe('utf8ByteLength', () => {
        it.each(['', 'abc', 'äöü', '€', '😀', '\ud800', 'a\udc00b', '\u0001"\\'])('matches TextEncoder for %j', (text) => {
            expect(utf8ByteLength(text)).toBe(new TextEncoder().encode(text).byteLength);
        });
    });

    describe('isWhatwgTarget', () => {
        it.each([
            ['/api/contents', undefined],
            ['/api/contents', 'a=1&b=%20x'],
            ['/api/content/system/users/Content__system__users.6ace02129dfd2ab0d4abfe30', undefined],
            ['/api/a%2Fb', undefined],
        ])('keeps %s ? %s', (path, query) => {
            expect(isWhatwgTarget(path, query)).toBe(true);
        });

        it.each([
            ['/api\\contents', undefined],
            ['/api/../system', undefined],
            ['/api/%2e%2e/system', undefined],
            ['/api/./contents', undefined],
            ['/api/contents#x', undefined],
            ['/api/contents', 'a=1#x'],
            ['/api/"x"', undefined],
            ['/api/contents', "a='1'"],
            ['/api/a b', undefined],
            ['//evil.example/api', undefined],
            ['api/contents', undefined],
            ['/api/ä', undefined],
        ])('refuses %s ? %s', (path, query) => {
            expect(isWhatwgTarget(path, query)).toBe(false);
        });
    });

    describe('parseCloudRequest', () => {
        it.each(CLOUD_METHODS)('accepts %s', (method) => {
            expect(refusal(parseCloudRequest(envelope({ method })))).toBeUndefined();
        });

        it('accepts x-tenant, date and a query, and returns only what the core uses', () => {
            const body = Buffer.from('{"a":1}');
            const request = parsed(parseCloudRequest(envelope({
                method: 'POST',
                query: 'a=1&b=%20x',
                headers: { authorization: AUTH, 'x-tenant': 'north', date: 'Mon, 12 Oct 2026 10:00:00 GMT', 'content-type': 'application/json', cookie: 'a=b', 'x-forwarded-for': '1.2.3.4', Host: 'evil' },
                body,
                via: 'cloud.herp.app',
                slug: 'his-print',
            })));
            expect(request).toEqual({
                id: ID,
                method: 'POST',
                path: '/api/contents',
                query: 'a=1&b=%20x',
                headers: { authorization: AUTH, 'x-tenant': 'north', date: 'Mon, 12 Oct 2026 10:00:00 GMT', 'content-type': 'application/json' },
                body,
                via: 'cloud.herp.app',
            });
        });

        it('keeps a body as a Buffer over the same bytes, and drops an empty one', () => {
            const bytes = new Uint8Array([1, 2, 3, 4]).subarray(1, 3);
            const request = parsed(parseCloudRequest(envelope({ method: 'PUT', body: bytes })));
            expect(Buffer.isBuffer(request.body)).toBe(true);
            expect([...request.body]).toEqual([2, 3]);
            expect((request.body as Buffer).buffer).toBe(bytes.buffer);
            expect(parsed(parseCloudRequest(envelope({ body: new Uint8Array(0) }))).body).toBeUndefined();
        });

        it('accepts a body of exactly the limit', () => {
            expect(refusal(parseCloudRequest(envelope({ method: 'POST', body: Buffer.alloc(CLOUD_TUNNEL_LIMITS.maxBodyBytes, 7) })))).toBeUndefined();
        });

        it('leaves a missing authorization to the Bearer bridge', () => {
            expect(parsed(parseCloudRequest(envelope({ headers: {} }))).headers).toEqual({});
        });

        it('drops a header it does not know, an uppercase name included', () => {
            expect(parsed(parseCloudRequest(envelope({ headers: { Authorization: AUTH, cookie: 'a=b' } }))).headers).toEqual({});
        });

        it.each([
            ['HEAD', envelope({ method: 'HEAD' })],
            ['a lowercase method', envelope({ method: 'get' })],
            ['no id', envelope({ id: undefined })],
            ['an empty id', envelope({ id: '' })],
            ['an id with a space', envelope({ id: 'a b' })],
            ['an id over 64 characters', envelope({ id: 'a'.repeat(65) })],
            ['a header with CR/LF', envelope({ headers: { authorization: AUTH, accept: 'a\r\nx-evil: 1' } })],
            ['a non-string header', envelope({ headers: { authorization: AUTH, accept: 1 } })],
            ['headers over 16 KiB', envelope({ headers: { authorization: AUTH, accept: 'a'.repeat(CLOUD_TUNNEL_LIMITS.maxHeaderBytes) } })],
            ['headers that are a list', envelope({ headers: [['authorization', AUTH]] })],
            ['a backslash', envelope({ path: '/api\\contents' })],
            ['a dot segment', envelope({ path: '/api/../system' })],
            ['an encoded dot segment', envelope({ path: '/api/%2e%2e/system' })],
            ['a fragment', envelope({ path: '/api/contents#x' })],
            ['a fragment in the query', envelope({ query: 'a=1#x' })],
            ['a raw quote', envelope({ path: '/api/"x"' })],
            ['a raw quote in the query', envelope({ query: "a='1'" })],
            ['a space', envelope({ path: '/api/a b' })],
            ['a protocol-relative target', envelope({ path: '//evil.example/api' })],
            ['a relative path', envelope({ path: 'api/contents' })],
            ['a path that is not a string', envelope({ path: ['/api'] })],
            ['a query that is not a string', envelope({ query: { a: 1 } })],
            ['a target over 8 KiB', envelope({ path: `/api/${'a'.repeat(CLOUD_TUNNEL_LIMITS.maxTargetBytes)}` })],
            ['a body that is a string', envelope({ body: '{"a":1}' })],
            ['a body that is an object', envelope({ body: { a: 1 } })],
            ['a via with a space', envelope({ via: 'cloud herp' })],
            ['a via that is not a string', envelope({ via: 1 })],
            ['a non-object', 'GET /api'],
            ['null', null],
        ])('refuses %s with envelope-invalid', (_label, input) => {
            expect(refusal(parseCloudRequest(input))).toBe('envelope-invalid');
        });

        it('refuses header values Node could not send', () => {
            expect(refusal(parseCloudRequest(envelope({ headers: { authorization: AUTH, 'x-tenant': 'r€' } })))).toBe('envelope-invalid');
            expect(refusal(parseCloudRequest(envelope({ headers: { authorization: AUTH, 'x-tenant': 'a\u0000b' } })))).toBe('envelope-invalid');
            expect(refusal(parseCloudRequest(envelope({ headers: { authorization: AUTH, 'x-tenant': 'résumé\tx' } })))).toBeUndefined();
        });

        it('refuses a body over 1 MiB with payload-too-large', () => {
            const result = parseCloudRequest(envelope({ method: 'POST', body: Buffer.alloc(CLOUD_TUNNEL_LIMITS.maxBodyBytes + 1) }));
            expect(refusal(result)).toBe('payload-too-large');
            expect((result as CloudTunnelError).status).toBe(413);
        });

        it('echoes what it can of an envelope it refuses', () => {
            expect(cloudEnvelopeIdOf(envelope({ method: 'HEAD' }))).toBe(ID);
            expect(cloudEnvelopeIdOf(envelope({ id: 'a b' }))).toBe('');
            expect(cloudEnvelopeIdOf('GET /api')).toBe('');
        });
    });
});
