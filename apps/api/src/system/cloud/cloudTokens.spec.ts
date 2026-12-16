import { createHash, createPublicKey, generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import {
    CLOUD_INSTANCE_ID_PATTERN,
    CLOUD_JWK_THUMBPRINT_VECTOR,
    CLOUD_TOKEN_TYPES,
    isCloudPublicJwk,
} from 'herp-core/cloud';
import type { CloudInstanceId, ICloudFingerprint, ICloudInstanceTokenClaims } from 'herp-core/cloud';
import { instanceTokenProblems } from '../../../test/cloudContract.js';
import { cloudJwkThumbprint, cloudPublicJwkOf } from './cloudKeys.js';
import { HANDSHAKE_IAT_LEEWAY_SECONDS, cloudCodeHash, mintInstanceToken, nextHandshakeIat } from './cloudTokens.js';
import type { ICloudInstanceSigner } from './cloudTokens.js';

/**
 * @file Spec of the key thumbprint, the code hash and the instance tokens the core signs.
 */

const INSTANCE_ID: CloudInstanceId = 'Instance.6acdbad5d35ae2c62c534ca9';
const FINGERPRINT: ICloudFingerprint = {
    db: createHash('sha256').update('db').digest('hex'),
    host: createHash('sha256').update('host').digest('hex'),
};
const ISSUED_AT = 1_790_000_000;

function newSigner(): ICloudInstanceSigner {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    return { instanceId: INSTANCE_ID, kid: cloudJwkThumbprint(cloudPublicJwkOf(privateKey)), privateKey };
}

function decode(token: string): { header: jwt.JwtHeader; payload: ICloudInstanceTokenClaims & Record<string, unknown> } {
    const decoded = jwt.decode(token, { complete: true });
    if (!decoded || typeof decoded.payload === 'string') {
        throw new Error('not a JWT');
    }
    return { header: decoded.header, payload: decoded.payload as ICloudInstanceTokenClaims & Record<string, unknown> };
}

describe('cloud keys', () => {
    it('compute the RFC 7638 thumbprint of the RFC 7517 A.1 key', () => {
        expect(cloudJwkThumbprint(CLOUD_JWK_THUMBPRINT_VECTOR.jwk)).toBe(CLOUD_JWK_THUMBPRINT_VECTOR.thumbprint);
    });

    it('export exactly the four public members of a private key', () => {
        const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
        const jwk = cloudPublicJwkOf(privateKey);
        expect(Object.keys(jwk).sort()).toEqual(['crv', 'kty', 'x', 'y']);
        expect(isCloudPublicJwk(jwk)).toBe(true);
    });

    it('refuse a key that is not P-256', () => {
        const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
        expect(() => cloudPublicJwkOf(privateKey)).toThrow('EC P-256');
    });
});

describe('cloudCodeHash', () => {
    it('is the base64url SHA-256 of the exact code', () => {
        expect(cloudCodeHash('abc')).toBe('ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
        expect(cloudCodeHash('abc ')).not.toBe(cloudCodeHash('abc'));
    });
});

describe('mintInstanceToken', () => {
    const signer = newSigner();
    const mint = (overrides: Partial<Parameters<typeof mintInstanceToken>[0]> = {}): string => mintInstanceToken({
        signer,
        audience: 'relay',
        issuedAt: ISSUED_AT,
        version: '0.8.6',
        fingerprint: FINGERPRINT,
        ...overrides,
    });

    it('signs ES256 with typ herp-instance+jwt and the key thumbprint as kid', () => {
        const verified = jwt.verify(mint(), createPublicKey(signer.privateKey), {
            algorithms: ['ES256'],
            complete: true,
            clockTimestamp: ISSUED_AT,
        });
        expect(verified.header).toEqual({ alg: 'ES256', typ: CLOUD_TOKEN_TYPES.instance, kid: signer.kid });
    });

    it('carries the claims of the contract, with a single audience and the five-minute lifetime', () => {
        const { payload } = decode(mint({ audience: 'api' }));
        expect(Object.keys(payload).sort()).toEqual(['aud', 'exp', 'fpr', 'iat', 'jti', 'sub', 'ver']);
        expect(payload.sub).toMatch(new RegExp(CLOUD_INSTANCE_ID_PATTERN));
        expect(payload.aud).toBe('api');
        expect(payload.iat).toBe(ISSUED_AT);
        expect(payload.exp - payload.iat).toBe(300);
        expect(payload.jti).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
        expect(payload.ver).toBe('0.8.6');
        expect(payload.fpr).toEqual(FINGERPRINT);
    });

    it('mints a fresh jti every time', () => {
        const ids = new Set(Array.from({ length: 20 }, () => decode(mint()).payload.jti));
        expect(ids.size).toBe(20);
    });

    it('carries cth on the claim proof only, and never act', () => {
        const proof = decode(mint({ audience: 'api', codeHash: cloudCodeHash('PAIR-1234') })).payload;
        expect(proof.cth).toBe(cloudCodeHash('PAIR-1234'));
        expect(proof.act).toBeUndefined();
        expect(decode(mint()).payload).not.toHaveProperty('cth');
    });

    it('meets the contract for the relay, for cloud-api and as a claim proof', () => {
        const publicJwk = cloudPublicJwkOf(signer.privateKey);
        const codeHash = cloudCodeHash('PAIR-1234');
        expect(instanceTokenProblems(mint(), { audience: 'relay', publicJwk })).toEqual([]);
        expect(instanceTokenProblems(mint({ audience: 'api' }), { audience: 'api', publicJwk })).toEqual([]);
        expect(instanceTokenProblems(mint({ audience: 'api', codeHash }), { audience: 'api', publicJwk, codeHash })).toEqual([]);
    });

    it('binds each token to its audience, its pairing code and its key', () => {
        const publicJwk = cloudPublicJwkOf(signer.privateKey);
        expect(instanceTokenProblems(mint(), { audience: 'api', publicJwk })).toEqual([expect.stringMatching(/^aud is "relay"/)]);
        const proof = mint({ audience: 'api', codeHash: cloudCodeHash('PAIR-1234') });
        expect(instanceTokenProblems(proof, { audience: 'api', publicJwk, codeHash: cloudCodeHash('PAIR-9999') })).toEqual([expect.stringMatching(/^cth/)]);
        expect(instanceTokenProblems(proof, { audience: 'api', publicJwk })).toEqual([expect.stringMatching(/^The claims are/)]);
        expect(instanceTokenProblems(mint(), { audience: 'relay', publicJwk: cloudPublicJwkOf(newSigner().privateKey) })).toEqual([
            'The header kid is not the thumbprint of the instance key.',
            expect.stringMatching(/^The signature is not the instance key's/),
        ]);
    });

    it('refuses to mint without a usable version, fingerprint or iat', () => {
        expect(() => mint({ version: '' })).toThrow('core version');
        expect(() => mint({ version: 'v'.repeat(65) })).toThrow('core version');
        expect(() => mint({ fingerprint: { db: 'ABC', host: FINGERPRINT.host } })).toThrow('fingerprint');
        expect(() => mint({ issuedAt: ISSUED_AT + 0.5 })).toThrow('whole seconds');
    });
});

describe('nextHandshakeIat', () => {
    it('follows the relay clock', () => {
        expect(nextHandshakeIat(ISSUED_AT)).toBe(ISSUED_AT);
        expect(nextHandshakeIat(ISSUED_AT, ISSUED_AT - 100)).toBe(ISSUED_AT);
    });

    it('never goes below the last connected handshake when the relay offset moves backwards', () => {
        expect(nextHandshakeIat(ISSUED_AT - 5, ISSUED_AT)).toBe(ISSUED_AT);
        expect(nextHandshakeIat(ISSUED_AT - HANDSHAKE_IAT_LEEWAY_SECONDS, ISSUED_AT)).toBe(ISSUED_AT);
    });

    it('drops a remembered iat too far ahead of the relay instead of looping on token-expired', () => {
        expect(nextHandshakeIat(ISSUED_AT - HANDSHAKE_IAT_LEEWAY_SECONDS - 1, ISSUED_AT)).toBe(ISSUED_AT - HANDSHAKE_IAT_LEEWAY_SECONDS - 1);
        expect(nextHandshakeIat(ISSUED_AT, ISSUED_AT + 86_400)).toBe(ISSUED_AT);
    });
});
