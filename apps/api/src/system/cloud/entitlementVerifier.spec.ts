import { generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { CLOUD_TOKEN_TYPES } from 'herp-core/cloud';
import type { CloudInstanceId, ICloudEntitlementClaims } from 'herp-core/cloud';
import { TestEntitlementSigner } from '../../../test/stubCloudApi.js';
import { verifyCloudEntitlement } from './entitlementVerifier.js';

/**
 * @file Spec of the entitlement verifier: which signed grants it reads and which it refuses.
 */

const INSTANCE: CloudInstanceId = 'Instance.6acdbad5d35ae2c62c534ca9';
const NOW = Math.floor(Date.parse('2026-10-15T12:00:00.000Z') / 1000);
const DAY = 24 * 60 * 60;

describe('verifyCloudEntitlement', () => {
    const signer = new TestEntitlementSigner();
    const anchor = { keys: signer.keys };

    const claims = (overrides: Partial<ICloudEntitlementClaims> = {}): ICloudEntitlementClaims => ({
        sub: INSTANCE,
        accountId: 'acct_his',
        slug: 'his-print',
        iat: NOW,
        exp: NOW + 7 * DAY,
        features: { relay: true, seats: 25 },
        ...overrides,
    });
    const verify = (token: string, nowSeconds = NOW, rejectFutureIat = false) => verifyCloudEntitlement(token, { anchor, instanceId: INSTANCE, nowSeconds, rejectFutureIat });
    const reasonOf = (token: string, nowSeconds = NOW, rejectFutureIat = false): string => {
        const result = verify(token, nowSeconds, rejectFutureIat);
        if (!('reason' in result)) {
            throw new Error('The token verified.');
        }
        return result.reason;
    };
    /** A JWT with any header and payload and no valid signature. */
    const unsigned = (header: Record<string, unknown>, payload: object): string =>
        `${Buffer.from(JSON.stringify(header)).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.`;

    it('reads what an anchor key signed for this instance', () => {
        expect(verify(signer.sign(claims()))).toEqual({ accountId: 'acct_his', slug: 'his-print', iat: NOW, exp: NOW + 7 * DAY, features: { relay: true, seats: 25 } });
    });

    it('still tells an expired grant, leaving exp to the caller', () => {
        expect(verify(signer.sign(claims()), NOW + 30 * DAY)).toMatchObject({ exp: NOW + 7 * DAY });
    });

    it('keeps the features it knows, each of its own type, and drops the rest', () => {
        const features = { relay: 'yes', seats: 25.5, remoteUi: true, 'relay.requestsPerDay': 5000, 'apps:App.1': true, 'apps:App.2': 'on', teleport: true };
        expect(verify(signer.sign({ ...claims(), features }))).toMatchObject({ features: { remoteUi: true, 'relay.requestsPerDay': 5000, 'apps:App.1': true } });
    });

    it('refuses a token for another instance', () => {
        expect(reasonOf(signer.sign(claims({ sub: 'Instance.000000000000000000000001' })))).toMatch(/does not verify/);
    });

    it('refuses another token type', () => {
        expect(reasonOf(signer.sign(claims(), { typ: CLOUD_TOKEN_TYPES.instance }))).toMatch(/type/);
    });

    it('refuses a key the anchor does not name, even with a known kid', () => {
        const stranger = new TestEntitlementSigner();
        expect(reasonOf(stranger.sign(claims()))).toMatch(/does not know/);
        expect(reasonOf(stranger.sign(claims(), { kid: signer.kid }))).toMatch(/does not verify/);
    });

    it('refuses HS256 signed with the anchor key as secret, and alg none', () => {
        const hs256 = jwt.sign(claims(), JSON.stringify(signer.publicJwk), { algorithm: 'HS256', header: { alg: 'HS256', typ: CLOUD_TOKEN_TYPES.entitlement, kid: signer.kid } });
        expect(reasonOf(hs256)).toMatch(/HS256/);
        expect(reasonOf(unsigned({ alg: 'none', typ: CLOUD_TOKEN_TYPES.entitlement, kid: signer.kid }, claims()))).toMatch(/none/);
    });

    it('refuses an ES256 signature by another curve key', () => {
        const other = generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).privateKey;
        const token = jwt.sign(claims(), other, { algorithm: 'ES384', header: { alg: 'ES384', typ: CLOUD_TOKEN_TYPES.entitlement, kid: signer.kid } });
        expect(reasonOf(token)).toMatch(/ES384/);
    });

    it('refuses missing or malformed claims', () => {
        expect(reasonOf(signer.sign({ ...claims(), accountId: '' }))).toMatch(/account/);
        expect(reasonOf(signer.sign({ ...claims(), slug: 'Not A Slug' }))).toMatch(/address/);
        expect(reasonOf(signer.sign({ ...claims(), features: ['relay'] }))).toMatch(/features/);
        expect(reasonOf(signer.sign({ ...claims(), exp: NOW - 1 }))).toMatch(/out of order/);
        expect(reasonOf('no.jwt')).toMatch(/not a JWT/);
        expect(reasonOf('x'.repeat(9000))).toMatch(/too long/);
    });

    it('refuses a token not yet valid by nbf', () => {
        expect(reasonOf(signer.sign({ ...claims(), nbf: NOW + 3600 }))).toMatch(/does not verify/);
    });

    it('refuses a fresh token issued in the future only when asked to', () => {
        const ahead = signer.sign(claims({ iat: NOW + 120, exp: NOW + 120 + 7 * DAY }));
        expect(verify(ahead)).toMatchObject({ iat: NOW + 120 });
        expect(reasonOf(ahead, NOW, true)).toMatch(/future/);
        expect(verify(signer.sign(claims({ iat: NOW + 30 })), NOW, true)).toMatchObject({ iat: NOW + 30 });
    });
});
