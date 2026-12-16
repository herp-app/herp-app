import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import * as cloud from './index.js';
import {
    CLOUD_API_KEY_ID_PATTERN,
    CLOUD_CLAIM_LABEL_MAX_LENGTH,
    CLOUD_CLOCK_TOLERANCE_SECONDS,
    CLOUD_ERROR_STATUS,
    CLOUD_INSTANCE_TOKEN_TTL_SECONDS,
    CLOUD_JWK_THUMBPRINT_VECTOR,
    CLOUD_MAX_CLOCK_OFFSET_MS,
    CLOUD_PAIRING_CODE_MAX_LENGTH,
    CLOUD_REQUEST_HEADERS,
    CLOUD_RESERVED_SLUGS,
    CLOUD_RESPONSE_HEADERS,
    CLOUD_SLUG_PATTERN,
    CLOUD_SOCKET_EVENTS,
    CLOUD_TOKEN_TYPES,
    CLOUD_TUNNEL_BYTE_BUDGETS,
    CLOUD_TUNNEL_HOST,
    CLOUD_TUNNEL_LIMITS,
    CLOUD_TUNNEL_TIMING,
    cloudJwkThumbprintInput,
    cloudRequestTarget,
    isCloudErrorCode,
    isCloudInstanceId,
    isCloudPublicJwk,
    isCloudSlug,
    parseCloudBearer,
} from './index.js';
import type { CloudSocketNoticeCode } from './index.js';

/**
 * @file Tests of the herp Cloud wire protocol: its readers and guards (request targets, slugs, ids
 * and keys, bearer parsing, token types), its limits and constants (error statuses, tunnel limits
 * and timing, socket notices and events), the header allowlists, which never carry cookies, the app
 * caller or the delegated user token, and the rules of the protocol folder (no tenant names, no
 * imports from outside, no Node globals).
 */

describe('cloudRequestTarget', () => {
    it('joins path and query with one question mark', () => {
        assert.equal(cloudRequestTarget({ path: '/api/content/crm/customers' }), '/api/content/crm/customers');
        assert.equal(cloudRequestTarget({ path: '/api/content/crm/customers', query: '' }), '/api/content/crm/customers');
        assert.equal(cloudRequestTarget({ path: '/api/content/crm/customers', query: 'limit=10&skip=20' }), '/api/content/crm/customers?limit=10&skip=20');
    });

    it('keeps the query byte for byte', () => {
        assert.equal(cloudRequestTarget({ path: '/api/content/crm/customers', query: 'q=O%27Brien%20GmbH' }), '/api/content/crm/customers?q=O%27Brien%20GmbH');
    });
});

describe('isCloudSlug', () => {
    it('accepts DNS labels of 3 to 32 characters', () => {
        for (const slug of ['his', 'kunde-a', 'a1b', 'k'.repeat(32)]) {
            assert.equal(isCloudSlug(slug), true, slug);
        }
    });

    it('refuses malformed labels', () => {
        for (const slug of ['', 'ab', 'k'.repeat(33), '-ab', 'ab-', 'a--b', 'xn--bcher-kva', 'His', 'his_print', 'his.print']) {
            assert.equal(isCloudSlug(slug), false, slug);
        }
    });

    it('refuses every reserved slug', () => {
        for (const slug of CLOUD_RESERVED_SLUGS) {
            assert.equal(isCloudSlug(slug), false, slug);
        }
    });
});

describe('CLOUD_RESERVED_SLUGS', () => {
    it('are 27 well-formed, unique labels', () => {
        const pattern = new RegExp(CLOUD_SLUG_PATTERN);
        for (const slug of CLOUD_RESERVED_SLUGS) {
            assert.match(slug, pattern);
        }
        assert.equal(new Set(CLOUD_RESERVED_SLUGS).size, CLOUD_RESERVED_SLUGS.length);
        assert.equal(CLOUD_RESERVED_SLUGS.length, 27);
    });
});

describe('isCloudInstanceId', () => {
    it('accepts an Instance hid', () => {
        assert.equal(isCloudInstanceId('Instance.6acdbad5d35ae2c62c534ca9'), true);
    });

    it('refuses every other shape', () => {
        const refused: Array<unknown> = [
            'Instance.6ACDBAD5D35AE2C62C534CA9',
            'App.6acdbad5d35ae2c62c534ca9',
            'Instance.',
            'Instance.6acdbad5d35ae2c62c534ca',
            'Instance.6acdbad5d35ae2c62c534ca90',
            ' Instance.6acdbad5d35ae2c62c534ca9',
            42,
            undefined,
            null,
        ];
        for (const value of refused) {
            assert.equal(isCloudInstanceId(value), false, String(value));
        }
    });
});

describe('isCloudPublicJwk', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const jwk = publicKey.export({ format: 'jwk' });

    it("accepts node:crypto's public export", () => {
        assert.equal(isCloudPublicJwk(jwk), true);
        // Every last character a coordinate can end in, with near certainty: 128 coordinates over 16 characters.
        for (let index = 0; index < 64; index++) {
            const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ format: 'jwk' });
            assert.equal(isCloudPublicJwk(key), true, JSON.stringify(key));
        }
    });

    it('refuses a private key, a PEM and anything but the four public members', () => {
        assert.equal(isCloudPublicJwk(privateKey.export({ format: 'jwk' })), false);
        assert.equal(isCloudPublicJwk(publicKey.export({ format: 'pem', type: 'spki' })), false);
        assert.equal(isCloudPublicJwk({ ...jwk, kid: 'instance' }), false);
        assert.equal(isCloudPublicJwk({ ...jwk, crv: 'P-384' }), false);
        assert.equal(isCloudPublicJwk({ ...jwk, x: String(jwk.x).slice(1) }), false);
        assert.equal(isCloudPublicJwk([jwk]), false);
        assert.equal(isCloudPublicJwk(null), false);
    });

    it('refuses a coordinate whose last character sets the two padding bits', () => {
        // node:crypto reads both as the vector's key and re-exports the canonical form, but their
        // thumbprints differ: a second key id for the same key.
        const { jwk: vector } = CLOUD_JWK_THUMBPRINT_VECTOR;
        assert.equal(vector.x.at(-1), '4');
        assert.equal(vector.y.at(-1), 'M');
        assert.equal(isCloudPublicJwk({ ...vector, x: `${vector.x.slice(0, -1)}5` }), false);
        assert.equal(isCloudPublicJwk({ ...vector, y: `${vector.y.slice(0, -1)}N` }), false);
    });
});

describe('cloudJwkThumbprintInput', () => {
    const thumbprint = (input: string): string => createHash('sha256').update(input, 'utf8').digest('base64url');

    it('yields the RFC 7638 thumbprint of the RFC 7517 A.1 key', () => {
        assert.equal(thumbprint(cloudJwkThumbprintInput(CLOUD_JWK_THUMBPRINT_VECTOR.jwk)), CLOUD_JWK_THUMBPRINT_VECTOR.thumbprint);
    });

    it('orders the members and leaves out whitespace', () => {
        const { jwk } = CLOUD_JWK_THUMBPRINT_VECTOR;
        assert.equal(cloudJwkThumbprintInput(jwk), `{"crv":"P-256","kty":"EC","x":"${jwk.x}","y":"${jwk.y}"}`);
    });

    it('takes the vector key for a public key', () => {
        assert.equal(isCloudPublicJwk(CLOUD_JWK_THUMBPRINT_VECTOR.jwk), true);
    });
});

describe('CLOUD_ERROR_STATUS', () => {
    it('maps every code to a 4xx or 5xx status', () => {
        for (const [code, status] of Object.entries(CLOUD_ERROR_STATUS)) {
            assert.ok(status >= 400 && status < 600, code);
            assert.equal(isCloudErrorCode(code), true, code);
        }
    });

    it('knows no inherited or foreign names', () => {
        for (const value of ['toString', 'constructor', '__proto__', 'hasOwnProperty', '', 403, undefined]) {
            assert.equal(isCloudErrorCode(value), false, String(value));
        }
    });

    it('answer a request that may have run with a 502 or 504, and a refused body with a 4xx', () => {
        for (const code of ['instance-error', 'instance-disconnected', 'response-too-large', 'instance-timeout'] as const) {
            assert.ok(CLOUD_ERROR_STATUS[code] === 502 || CLOUD_ERROR_STATUS[code] === 504, code);
        }
        assert.equal(CLOUD_ERROR_STATUS['payload-too-large'], 413);
    });
});

describe('header allowlists', () => {
    const lists = { request: CLOUD_REQUEST_HEADERS, response: CLOUD_RESPONSE_HEADERS };

    for (const [side, headers] of Object.entries(lists)) {
        it(`${side} headers are lowercase and unique`, () => {
            for (const header of headers) {
                assert.equal(header, header.toLowerCase());
            }
            assert.equal(new Set(headers).size, headers.length);
        });
    }

    it('carry no cookie, host, caller, user token or timing', () => {
        const all: ReadonlyArray<string> = [...CLOUD_REQUEST_HEADERS, ...CLOUD_RESPONSE_HEADERS];
        for (const header of ['cookie', 'set-cookie', 'host', 'x-herp-caller', 'x-herp-user-token', 'server-timing', 'x-forwarded-host']) {
            assert.equal(all.includes(header), false, header);
        }
    });

    it('pass x-tenant on, unconditionally', () => {
        assert.equal((CLOUD_REQUEST_HEADERS as ReadonlyArray<string>).includes('x-tenant'), true);
    });
});

describe('CLOUD_TUNNEL_LIMITS', () => {
    it('fit the largest JSON part, even fully escaped, into maxJsonPartBytes', () => {
        const { maxTargetBytes, maxHeaderBytes, maxJsonPartBytes } = CLOUD_TUNNEL_LIMITS;
        assert.ok(2 * (maxTargetBytes + maxHeaderBytes) + 4 * 1024 <= maxJsonPartBytes);
    });

    it("size a frame for a full body plus a JSON part, above socket.io's default", () => {
        const { maxBodyBytes, maxJsonPartBytes, maxFrameBytes } = CLOUD_TUNNEL_LIMITS;
        assert.equal(maxBodyBytes + maxJsonPartBytes, maxFrameBytes);
        assert.ok(maxFrameBytes > 1e6);
    });
});

describe('CLOUD_TUNNEL_BYTE_BUDGETS', () => {
    const { relayInbound, coreOutbound } = CLOUD_TUNNEL_BYTE_BUDGETS;
    const { maxBodyBytes, maxJsonPartBytes, maxInFlight } = CLOUD_TUNNEL_LIMITS;

    it("keep the core's budget below the relay's, in burst and in refill", () => {
        assert.ok(coreOutbound.capacityBytes < relayInbound.capacityBytes);
        assert.ok(coreOutbound.refillBytesPerSecond < relayInbound.refillBytesPerSecond);
    });

    it('let the core send at least one full answer', () => {
        assert.ok(coreOutbound.capacityBytes >= maxBodyBytes + maxJsonPartBytes);
        assert.ok(coreOutbound.refillBytesPerSecond >= maxBodyBytes + maxJsonPartBytes);
    });

    it("fit a full window of answers into the relay's burst", () => {
        assert.ok(relayInbound.capacityBytes >= maxInFlight * (maxBodyBytes + maxJsonPartBytes));
    });
});

describe('CLOUD_TUNNEL_TIMING', () => {
    it('give up on a heartbeat before the next one is due', () => {
        assert.ok(CLOUD_TUNNEL_TIMING.heartbeatTimeoutMs < CLOUD_TUNNEL_TIMING.heartbeatIntervalMs);
    });
});

describe('CLOUD_MAX_CLOCK_OFFSET_MS', () => {
    it('is ten minutes', () => {
        assert.equal(CLOUD_MAX_CLOCK_OFFSET_MS, 10 * 60 * 1000);
    });

    it("corrects more than a verifier's tolerance and a token's lifetime, so a skewed core can still mint", () => {
        assert.ok(CLOUD_MAX_CLOCK_OFFSET_MS > CLOUD_CLOCK_TOLERANCE_SECONDS * 1000);
        assert.ok(CLOUD_MAX_CLOCK_OFFSET_MS > CLOUD_INSTANCE_TOKEN_TTL_SECONDS * 1000);
    });
});

describe('claim lengths', () => {
    it("match cloud-api's claim schema", () => {
        assert.equal(CLOUD_PAIRING_CODE_MAX_LENGTH, 64);
        assert.equal(CLOUD_CLAIM_LABEL_MAX_LENGTH, 80);
    });
});

describe('CLOUD_TOKEN_TYPES', () => {
    it('are four distinct JWT types', () => {
        const types: ReadonlyArray<string> = Object.values(CLOUD_TOKEN_TYPES);
        assert.equal(types.length, 4);
        assert.equal(new Set(types).size, types.length);
        for (const type of types) {
            assert.match(type, /^herp-[a-z-]+\+jwt$/);
        }
    });
});

describe('CLOUD_TUNNEL_HOST', () => {
    it('keeps its explicit port in a URL, the way herp-connect signs it', () => {
        assert.equal(new URL('/x', `http://${CLOUD_TUNNEL_HOST}`).host, CLOUD_TUNNEL_HOST);
    });

    it('never resolves', () => {
        assert.match(new URL(`http://${CLOUD_TUNNEL_HOST}`).hostname, /\.invalid$/);
    });
});

describe('parseCloudBearer', () => {
    const keyId = '6acdbad5c7e8f8014b9f0b44';

    it('splits key id and secret', () => {
        assert.deepEqual(parseCloudBearer(`Bearer ${keyId}.s3cr3t`), { keyId, secret: 's3cr3t' });
        assert.deepEqual(parseCloudBearer(`bearer ${keyId}.s3cr3t`), { keyId, secret: 's3cr3t' });
        assert.deepEqual(parseCloudBearer(`BEARER ${keyId}.s3cr3t`), { keyId, secret: 's3cr3t' });
        assert.deepEqual(parseCloudBearer(`Bearer ${keyId}.$%&/?!`), { keyId, secret: '$%&/?!' });
        assert.deepEqual(parseCloudBearer(`Bearer ${keyId}.${'x'.repeat(256)}`), { keyId, secret: 'x'.repeat(256) });
    });

    it('splits at the first dot, so a secret may contain dots', () => {
        assert.deepEqual(parseCloudBearer(`Bearer ${keyId}.a.b.c`), { keyId, secret: 'a.b.c' });
    });

    it('refuses everything else', () => {
        const refused: Array<string | undefined> = [
            undefined,
            '',
            'Bearer',
            'Bearer ',
            `Bearer ${keyId}`,
            `Bearer ${keyId}.`,
            `Bearer ${keyId}.${'x'.repeat(257)}`,
            `Bearer ${keyId.toUpperCase()}.secret`,
            `Bearer Content__system__userApiKeys.${keyId}.secret`,
            `Bearer ${keyId.slice(1)}.secret`,
            `Bearer ${keyId}0.secret`,
            `Bearer  ${keyId}.secret`,
            `Bearer\t${keyId}.secret`,
            `Bearer ${keyId}.sec ret`,
            `Bearer ${keyId}.secret `,
            `Bearer ${keyId}.säcret`,
            `Basic ${keyId}.secret`,
            `Signature keyId="${keyId}",algorithm="hmac-sha256",headers="(request-target) host",signature="c2lnbmF0dXJl"`,
            `${keyId}.secret`,
        ];
        for (const authorization of refused) {
            assert.equal(parseCloudBearer(authorization), undefined, String(authorization));
        }
    });

    it('yields key ids in the shared pattern', () => {
        assert.match(parseCloudBearer(`Bearer ${keyId}.secret`)?.keyId ?? '', new RegExp(CLOUD_API_KEY_ID_PATTERN));
    });
});

describe('socket notices', () => {
    // A record over the union: a missing or a surplus code fails to compile, so its keys are the vocabulary.
    const vocabulary: Record<CloudSocketNoticeCode, true> = {
        'token-invalid': true,
        'token-expired': true,
        'instance-revoked': true,
        'instance-unknown': true,
        'protocol-unsupported': true,
        'rate-limited': true,
        'replaced': true,
        'relay-shutdown': true,
    };

    it('borrow every code but replaced and relay-shutdown from the error vocabulary', () => {
        const own = Object.keys(vocabulary).filter((code) => !isCloudErrorCode(code)).sort();
        assert.deepEqual(own, ['relay-shutdown', 'replaced']);
    });

    it('never ask a core to wait for a subscription', () => {
        assert.equal(Object.hasOwn(vocabulary, 'subscription-required'), false);
    });
});

describe('CLOUD_SOCKET_EVENTS', () => {
    it("avoid socket.io's reserved event names", () => {
        const reserved = ['connect', 'connect_error', 'disconnect', 'disconnecting', 'newListener', 'removeListener'];
        for (const name of Object.values(CLOUD_SOCKET_EVENTS)) {
            assert.equal(reserved.includes(name), false, name);
        }
    });

    it('are unique kebab-case names', () => {
        const names: ReadonlyArray<string> = Object.values(CLOUD_SOCKET_EVENTS);
        assert.equal(new Set(names).size, names.length);
        for (const name of names) {
            assert.match(name, /^[a-z]+(?:-[a-z]+)*$/);
        }
    });
});

describe('the protocol folder', () => {
    const folder = new URL('.', import.meta.url);
    const sources = readdirSync(folder).filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'));
    const code = (file: string): string => readFileSync(new URL(file, folder), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/[^\n]*/g, '$1');

    it('finds the concept files and the barrel to check', () => {
        for (const file of ['entitlement.ts', 'envelope.ts', 'errors.ts', 'identity.ts', 'index.ts', 'protocol.ts', 'socket.ts', 'tokens.ts']) {
            assert.equal(sources.includes(file), true, file);
        }
    });

    it('names a tenant only in the opaque x-tenant header literal', () => {
        for (const file of sources) {
            assert.doesNotMatch(code(file).replaceAll("'x-tenant'", ''), /tenant/i, file);
        }
    });

    it('exports no tenant-named value', () => {
        assert.deepEqual(Object.keys(cloud).filter((name) => /tenant/i.test(name)), []);
    });

    it('imports nothing from outside the folder', () => {
        for (const file of sources) {
            // Static, type-only, re-export and side-effect imports, in either quote style.
            for (const [, specifier] of code(file).matchAll(/\b(?:from|import)\s*['"]([^'"]+)['"]/g)) {
                assert.match(specifier, /^\.\/[a-z]+\.js$/, `${file} imports ${specifier}`);
            }
            assert.doesNotMatch(code(file), /\bimport\s*\(|\brequire\s*\(/, file);
        }
    });

    it('uses no Node global', () => {
        // The package compiles with Node's types, so tsc would not stop a Buffer here.
        for (const file of sources) {
            assert.doesNotMatch(code(file), /\b(?:Buffer|process|require|global|__dirname|__filename|setImmediate)\b/, file);
        }
    });
});
