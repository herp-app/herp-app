import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    CLOUD_CAPABILITIES,
    CLOUD_REQUEST_HEADERS,
    CLOUD_RESPONSE_HEADERS,
    CLOUD_SOCKET_EVENTS,
    CLOUD_TRANSFER_DEFAULTS,
    CLOUD_TRANSFER_REQUEST_HEADERS,
    CLOUD_TRANSFER_RESPONSE_HEADERS,
    CLOUD_TRANSFER_ROUTES,
    CLOUD_TUNNEL_LIMITS,
    cloudTransferLimits,
    cloudTransferPath,
    cloudTransferIdOfPath,
    isCloudTransferId,
    isCloudTransferRoute,
    parseCloudTransferControl,
} from './index.js';

/**
 * @file Tests of the transfer channel's shared rules: which routes stream through their own
 * connection, the headers a transfer carries, the limits a plan or an instance may set, the
 * transfer id and its path on the relay, and the control frames on the transfer socket.
 */

describe('isCloudTransferRoute', () => {
    it('takes the asset uploads and downloads', () => {
        assert.equal(isCloudTransferRoute('POST', '/api/assets'), true);
        assert.equal(isCloudTransferRoute('PUT', '/api/assets/Asset.6a1f0c2b9e8d7c6b5a4f3e2d'), true);
        assert.equal(isCloudTransferRoute('PUT', '/api/assets/Asset.6a1f0c2b9e8d7c6b5a4f3e2d/preview'), true);
        assert.equal(isCloudTransferRoute('GET', '/api/assets/Asset.6a1f0c2b9e8d7c6b5a4f3e2d/blob'), true);
        assert.equal(isCloudTransferRoute('GET', '/api/assets/Asset.6a1f0c2b9e8d7c6b5a4f3e2d/preview'), true);
        assert.equal(isCloudTransferRoute('GET', '/api/assets/a1/versions/v2/blob'), true);
    });

    it('leaves every other route to the envelope', () => {
        assert.equal(isCloudTransferRoute('GET', '/api/assets/Asset.6a1f0c2b9e8d7c6b5a4f3e2d'), false);
        assert.equal(isCloudTransferRoute('DELETE', '/api/assets/a1'), false);
        assert.equal(isCloudTransferRoute('GET', '/api/assets'), false);
        assert.equal(isCloudTransferRoute('POST', '/api/content/crm/customers'), false);
        assert.equal(isCloudTransferRoute('GET', '/api/assets//blob'), false);
        assert.equal(isCloudTransferRoute('GET', '/api/assets/a1/blob/'), false);
        assert.equal(isCloudTransferRoute('GET', '/shop/api/assets/a1/blob'), false);
        assert.equal(isCloudTransferRoute('get', '/api/assets/a1/blob'), false);
    });

    it('lists each route once', () => {
        const keys = CLOUD_TRANSFER_ROUTES.map((route) => `${route.method} ${route.url}`);
        assert.equal(new Set(keys).size, keys.length);
    });
});

describe('transfer headers', () => {
    it('carry everything the envelope carries, plus length and ranges', () => {
        for (const header of CLOUD_REQUEST_HEADERS) {
            assert.ok((CLOUD_TRANSFER_REQUEST_HEADERS as ReadonlyArray<string>).includes(header), header);
        }
        for (const header of CLOUD_RESPONSE_HEADERS) {
            assert.ok((CLOUD_TRANSFER_RESPONSE_HEADERS as ReadonlyArray<string>).includes(header), header);
        }
        for (const header of ['content-length', 'range', 'if-range']) {
            assert.ok((CLOUD_TRANSFER_REQUEST_HEADERS as ReadonlyArray<string>).includes(header), header);
        }
        for (const header of ['content-length', 'content-range', 'accept-ranges', 'last-modified']) {
            assert.ok((CLOUD_TRANSFER_RESPONSE_HEADERS as ReadonlyArray<string>).includes(header), header);
        }
    });

    it('stay lowercase and unique, and never carry cookies', () => {
        for (const list of [CLOUD_TRANSFER_REQUEST_HEADERS, CLOUD_TRANSFER_RESPONSE_HEADERS]) {
            assert.equal(new Set(list).size, list.length);
            for (const header of list) {
                assert.equal(header, header.toLowerCase());
            }
            for (const header of ['cookie', 'set-cookie', 'host', 'transfer-encoding', 'connection']) {
                assert.equal((list as ReadonlyArray<string>).includes(header), false, header);
            }
        }
    });
});

describe('cloudTransferLimits', () => {
    it('falls back to the start values', () => {
        assert.deepEqual(CLOUD_TRANSFER_DEFAULTS, { atOnce: 4, maxMiB: 1024, maxMinutes: 30 });
        assert.deepEqual(cloudTransferLimits({}), { atOnce: 4, maxBytes: 1024 * 1024 * 1024, maxSeconds: 30 * 60 });
    });

    it('takes the values of the entitlement one by one', () => {
        assert.deepEqual(cloudTransferLimits({ 'relay.transfersAtOnce': 8 }), { atOnce: 8, maxBytes: 1024 * 1024 * 1024, maxSeconds: 1800 });
        assert.deepEqual(
            cloudTransferLimits({ 'relay.transfersAtOnce': 2, 'relay.transferMaxMiB': 5 * 1024, 'relay.transferMaxMinutes': 120 }),
            { atOnce: 2, maxBytes: 5 * 1024 * 1024 * 1024, maxSeconds: 7200 },
        );
    });

    it('switches transfers off with 0 at once', () => {
        assert.equal(cloudTransferLimits({ 'relay.transfersAtOnce': 0 }).atOnce, 0);
    });

    it('ignores values that are no positive integer for size and duration', () => {
        assert.deepEqual(
            cloudTransferLimits({ 'relay.transfersAtOnce': -1, 'relay.transferMaxMiB': 0, 'relay.transferMaxMinutes': 1.5 }),
            { atOnce: 4, maxBytes: 1024 * 1024 * 1024, maxSeconds: 1800 },
        );
    });

    it('is above the envelope limit, or a transfer would not help', () => {
        assert.ok(cloudTransferLimits({}).maxBytes > CLOUD_TUNNEL_LIMITS.maxBodyBytes);
    });
});

describe('transfer ids and paths', () => {
    it('are 128 random bits in base64url', () => {
        assert.equal(isCloudTransferId('AAAAAAAAAAAAAAAAAAAAAA'), true);
        assert.equal(isCloudTransferId('q1-_Zz09q1-_Zz09q1-_Zz'), true);
        assert.equal(isCloudTransferId('AAAAAAAAAAAAAAAAAAAAA'), false);
        assert.equal(isCloudTransferId('AAAAAAAAAAAAAAAAAAAAAAA'), false);
        assert.equal(isCloudTransferId('AAAAAAAAAAAAAAAAAAAA+/'), false);
        assert.equal(isCloudTransferId(42), false);
    });

    it('build and read the path on the relay', () => {
        const id = 'q1-_Zz09q1-_Zz09q1-_Zz';
        assert.equal(cloudTransferPath(id), `/transfer/${id}`);
        assert.equal(cloudTransferIdOfPath(`/transfer/${id}`), id);
        assert.equal(cloudTransferIdOfPath(`/transfer/${id}?x=1`), undefined);
        assert.equal(cloudTransferIdOfPath(`/transfer/${id}/more`), undefined);
        assert.equal(cloudTransferIdOfPath('/transfer/short'), undefined);
        assert.equal(cloudTransferIdOfPath(`/socket.io/${id}`), undefined);
    });
});

describe('parseCloudTransferControl', () => {
    it('reads the head and the end', () => {
        assert.deepEqual(parseCloudTransferControl('{"type":"end"}'), { type: 'end' });
        assert.deepEqual(
            parseCloudTransferControl('{"type":"head","status":206,"headers":{"content-range":"bytes 0-9/100","x-other":"no"}}'),
            { type: 'head', status: 206, headers: { 'content-range': 'bytes 0-9/100' } },
        );
    });

    it('refuses anything else', () => {
        for (const text of ['', 'end', '[]', '{"type":"head","status":99,"headers":{}}', '{"type":"head","status":200}', '{"type":"head","status":200,"headers":{"etag":1}}', '{"type":"other"}', `{"type":"head","status":200,"headers":{"etag":"${'x'.repeat(70_000)}"}}`]) {
            assert.equal(parseCloudTransferControl(text), undefined, text.slice(0, 60));
        }
    });
});

describe('the transfer event', () => {
    it('has a name and a capability of its own', () => {
        assert.equal(CLOUD_SOCKET_EVENTS.transfer, 'transfer');
        assert.deepEqual([...CLOUD_CAPABILITIES], ['transfer']);
    });
});
