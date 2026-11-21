import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ICloudConnectTunnel } from '../ICloudConnect.js';
import { CLOUD_PROTOCOL_VERSION, cloudRequestTarget } from './index.js';
import type {
    CloudEnvelopeAnswer,
    CloudEnvelopePost,
    ICloudErrorBody,
    ICloudFeatures,
    ICloudInstanceTokenClaims,
    ICloudInstanceUserTokenClaims,
    ICloudRequest,
    ICloudResponse,
    ICloudSocketAuth,
    ICloudSocketNotice,
} from './index.js';

/**
 * @file Type checks of the cloud contract: the shapes compile as the core and the relay use them.
 */

/*
 * The protocol's types as a compile-time contract: every line under a `@ts-expect-error` must fail to
 * compile, and every other line must compile. `tsc -p tsconfig.test.json`, the first half of this
 * package's `test` script, checks that; at runtime the cases are plain objects. Each refused value
 * differs from an accepted one in the single member its comment names, so no unrelated error can
 * satisfy its `@ts-expect-error`.
 */

const request: ICloudRequest = {
    id: 'b6f0c0de-4a5e-4c1e-9d43-2f1a7c3e9b10',
    method: 'POST',
    path: '/api/content/crm/customers',
    query: 'limit=10',
    headers: { 'content-type': 'application/json', 'x-tenant': 'herp' },
    body: new Uint8Array([123, 125]),
};
const response: ICloudResponse = { id: request.id, status: 201, headers: { location: '/api/content/crm/customers/1' }, body: new Uint8Array() };
const post: CloudEnvelopePost = { method: 'GET', path: '/api/health', headers: {}, body: 'e30=', encoding: 'base64' };
const answer: CloudEnvelopeAnswer = { id: request.id, status: 200, headers: { etag: '"1"' }, body: '{}' };
const refusal: ICloudErrorBody = { code: 'response-too-large', message: 'The answer exceeds the body limit.' };
const features: ICloudFeatures = { relay: true, 'relay.requestsPerDay': 10_000, seats: 10, 'apps:App.6acdbad5fa04c30e1b907ea3': true };
const claims: ICloudInstanceTokenClaims = {
    sub: 'Instance.6acdbad5d35ae2c62c534ca9', aud: 'api', iat: 1, exp: 301, jti: 'j', ver: '0.8.6', fpr: { db: 'a', host: 'b' }, cth: 'h',
};
const userClaims: ICloudInstanceUserTokenClaims = {
    sub: claims.sub, aud: 'api', iat: 1, exp: 301, jti: 'j', ver: '0.8.6', fpr: claims.fpr, act: { sub: 'Content__system__users.6acdc4637173053a560f705c' },
};
const auth: ICloudSocketAuth = { token: 'jwt', protocol: CLOUD_PROTOCOL_VERSION };
const notice: ICloudSocketNotice = { code: 'replaced', message: 'A newer tunnel took over.', reconnect: 'backoff', retryAfterSeconds: 60, serverTime: '2026-10-13T00:00:00.000Z' };
const tunnel: ICloudConnectTunnel = { enabled: true, state: 'stopped', since: '2026-10-13T00:00:00.000Z', reason: 'instance-revoked', inFlight: 0 };

describe('the protocol types', () => {
    it('accept what the protocol defines', () => {
        assert.equal(cloudRequestTarget(request), '/api/content/crm/customers?limit=10');
        for (const value of [response, post, answer, refusal, features, claims, userClaims, auth, notice, tunnel]) {
            assert.equal(typeof value, 'object');
        }
    });

    it('refuse, at compile time, what the protocol leaves out', () => {
        // @ts-expect-error no tenant field: a tenant travels only as the opaque x-tenant header
        const requestWithTenant: ICloudRequest = { ...request, tenant: 'herp' };
        // @ts-expect-error no tenant field on the answer either
        const responseWithTenant: ICloudResponse = { ...response, tenant: 'herp' };
        // @ts-expect-error no request header outside the allowlist
        const cookie: ICloudRequest = { ...request, headers: { cookie: 'session=1' } };
        // @ts-expect-error no response header outside the allowlist
        const setCookie: ICloudResponse = { ...response, headers: { 'set-cookie': 'session=1' } };
        // @ts-expect-error no HEAD
        const head: ICloudRequest = { ...request, method: 'HEAD' };
        // @ts-expect-error on the socket a body is bytes, never a string
        const stringBody: ICloudRequest = { ...request, body: '{}' };
        // @ts-expect-error the relay assigns the id of a posted envelope
        const postWithId: CloudEnvelopePost = { ...post, id: request.id };
        // @ts-expect-error the relay sets via itself
        const postWithVia: CloudEnvelopePost = { ...post, via: 'cloud.herp.app' };
        // @ts-expect-error the error codes are a closed vocabulary
        const teapot: ICloudErrorBody = { ...refusal, code: 'teapot' };
        // @ts-expect-error relay is a flag
        const relayCount: ICloudFeatures = { ...features, relay: 5 };
        // @ts-expect-error act is for user tokens only
        const coreWithAct: ICloudInstanceTokenClaims = { ...claims, act: userClaims.act };
        // @ts-expect-error a user token names its user
        const userWithoutAct: ICloudInstanceUserTokenClaims = { sub: claims.sub, aud: 'api', iat: 1, exp: 301, jti: 'j', ver: '0.8.6', fpr: claims.fpr };
        // @ts-expect-error a user token never addresses the relay
        const userForRelay: ICloudInstanceUserTokenClaims = { ...userClaims, aud: 'relay' };
        // @ts-expect-error the claim hash is no user-token claim
        const userWithCth: ICloudInstanceUserTokenClaims = { ...userClaims, cth: 'h' };
        // @ts-expect-error the handshake announces only the capabilities of the protocol
        const capabilities: ICloudSocketAuth = { ...auth, capabilities: ['x-tenant'] };
        // @ts-expect-error a notice asks for a backoff or for nothing, never to wait for an entitlement
        const afterEntitlement: ICloudSocketNotice = { ...notice, reconnect: 'after-entitlement' };
        // @ts-expect-error a lapsed subscription refuses requests and closes no tunnel
        const subscription: ICloudSocketNotice = { ...notice, code: 'subscription-required' };
        // @ts-expect-error a tunnel is never held
        const held: ICloudConnectTunnel = { ...tunnel, state: 'held' };

        const refused = [
            requestWithTenant, responseWithTenant, cookie, setCookie, head, stringBody, postWithId, postWithVia, teapot, relayCount,
            coreWithAct, userWithoutAct, userForRelay, userWithCth, capabilities, afterEntitlement, subscription, held,
        ];
        // At runtime they are plain objects; tsc did the checking.
        for (const value of refused) {
            assert.equal(typeof value, 'object');
        }
    });
});
