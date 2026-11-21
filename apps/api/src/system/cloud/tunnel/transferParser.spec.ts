import { CLOUD_TUNNEL_LIMITS } from 'herp-types/cloud';
import type { CloudErrorCode, ICloudTransferOpen } from 'herp-types/cloud';
import { parseCloudTransferOpen } from './transferParser.js';
import { CloudTunnelError } from './tunnelErrors.js';

/**
 * @file The core's reader of the relay's `transfer` event: the transfer id, the request as an
 * envelope reads it (method, WHATWG target, header values), the transfer headers (length and
 * ranges) kept and unknown ones dropped, and the limits the relay names.
 */

const ID = 'q1-_Zz09q1-_Zz09q1-_Zz';
const AUTH = 'Bearer 0123456789abcdef01234567.secret';

function open(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: ID,
        method: 'POST',
        path: '/api/assets',
        headers: { authorization: AUTH, 'content-type': 'multipart/form-data; boundary=x', 'content-length': '3145728' },
        maxBytes: 1024 * 1024 * 1024,
        maxSeconds: 1800,
        ...overrides,
    };
}

function refusal(result: ICloudTransferOpen | CloudTunnelError): CloudErrorCode | undefined {
    return result instanceof CloudTunnelError ? result.code : undefined;
}

function parsed(result: ICloudTransferOpen | CloudTunnelError): ICloudTransferOpen {
    if (result instanceof CloudTunnelError) {
        throw result;
    }
    return result;
}

describe('parseCloudTransferOpen', () => {
    it('reads a transfer with its headers and limits', () => {
        expect(parsed(parseCloudTransferOpen(open({ query: 'folder=x', via: 'cloud.herp.app' })))).toEqual({
            id: ID,
            method: 'POST',
            path: '/api/assets',
            query: 'folder=x',
            headers: { authorization: AUTH, 'content-type': 'multipart/form-data; boundary=x', 'content-length': '3145728' },
            maxBytes: 1024 * 1024 * 1024,
            maxSeconds: 1800,
            via: 'cloud.herp.app',
        });
    });

    it('keeps the range headers and drops headers it does not know', () => {
        const result = parsed(parseCloudTransferOpen(open({ method: 'GET', path: '/api/assets/a1/blob', headers: { authorization: AUTH, range: 'bytes=0-99', 'if-range': '"e1"', cookie: 'a=b', 'x-new': '1' } })));
        expect(result.headers).toEqual({ authorization: AUTH, range: 'bytes=0-99', 'if-range': '"e1"' });
    });

    it.each([
        ['no object', 'x'],
        ['an id that is no transfer id', open({ id: '5f0c6a5e-6a39-4d43-8d4a-2a8e7d3b9a10' })],
        ['an unknown method', open({ method: 'HEAD' })],
        ['a target not in WHATWG form', open({ path: '/api/../assets' })],
        ['a header value with a line break', open({ headers: { authorization: AUTH, range: 'bytes=0-\r\nx: y' } })],
        ['headers that are no object', open({ headers: 'x' })],
        ['a size that is no positive integer', open({ maxBytes: 0 })],
        ['a duration that is no positive integer', open({ maxSeconds: 1.5 })],
        ['a missing size', open({ maxBytes: undefined })],
        ['a via that is not visible ASCII', open({ via: 'a b' })],
        ['a body', open({ body: Buffer.from('x') })],
    ])('refuses %s', (_label, raw) => {
        expect(refusal(parseCloudTransferOpen(raw))).toBe('envelope-invalid');
    });

    it('refuses headers above the limit', () => {
        const headers = { authorization: AUTH, range: 'x'.repeat(CLOUD_TUNNEL_LIMITS.maxHeaderBytes) };
        expect(refusal(parseCloudTransferOpen(open({ headers })))).toBe('envelope-invalid');
    });
});
