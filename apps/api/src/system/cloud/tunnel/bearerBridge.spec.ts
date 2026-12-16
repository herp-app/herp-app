import type { FastifyInstance, FastifyPluginCallback, FastifyRequest } from 'fastify';
import Fastify from 'fastify';
import FastifyApiKey from 'fastify-api-key';
import type { FastifyApiKeyOptions } from 'fastify-api-key';
import { CLOUD_TUNNEL_HOST } from 'herp-core/cloud';
import { bridgeCloudBearer } from './bearerBridge.js';

/**
 * @file Spec of the bridge that turns a Bearer api key into a request signature the api key plugin
 * verifies.
 */

const KEY_ID = '0123456789abcdef01234567';
/** A secret from the alphabet core api keys are generated from, with the characters that need care. */
const SECRET = 'aB3$%&/?!xY9zQ.w=k';

/**
 * The plugin as the core registers it. Its typings declare an ES default export, but the package is
 * CommonJS, so under NodeNext the default import is typed as the whole module while it is the plugin.
 */
const apiKeyPlugin = FastifyApiKey as unknown as FastifyPluginCallback<FastifyApiKeyOptions>;

/**
 * The Bearer bridge against fastify-api-key itself, the plugin the core's api-key auth runs on:
 * the signature it computes verifies there for the right secret only, over the injected target
 * byte for byte, the tunnel's host and a fresh date.
 */
describe('bridgeCloudBearer', () => {
    let app: FastifyInstance;
    const seen: Array<{ url: string; authorization: string | undefined }> = [];

    beforeAll(async () => {
        app = Fastify();
        const getSecret = (_request: FastifyRequest, keyId: string, callback: (error: Error | null | undefined, secret: string | undefined) => void): void => {
            if (keyId === KEY_ID) {
                callback(null, SECRET);
            } else {
                callback(new Error('Unauthenticated'), undefined);
            }
        };
        await app.register(apiKeyPlugin, { getSecret });
        app.addHook('onRequest', async (request) => {
            await request.apiKeyVerify();
            seen.push({ url: request.url, authorization: request.headers.authorization });
        });
        app.route({ method: ['GET', 'POST'], url: '/api/content/:bundle/:entity', handler: async () => ({ ok: true }) });
        await app.ready();
    });

    afterAll(async () => {
        await app.close();
    });

    function inject(method: 'GET' | 'POST', target: string, headers: Record<string, string>) {
        return app.inject({ method, url: target, headers: { ...headers, host: CLOUD_TUNNEL_HOST } });
    }

    it('signs a request fastify-api-key verifies, query and all', async () => {
        const target = '/api/content/his/order?filter=%7B%22a%22%3A1%7D&q=a+b';
        const bridged = bridgeCloudBearer('GET', target, `Bearer ${KEY_ID}.${SECRET}`);
        expect(bridged).toBeDefined();
        expect(bridged.keyId).toBe(KEY_ID);
        expect(bridged.authorization).toMatch(/^Signature keyId="0123456789abcdef01234567",algorithm="hmac-sha256",headers="\(request-target\) host date",signature="[A-Za-z0-9+/]+=*"$/);
        expect(bridged.authorization).not.toContain(SECRET);

        const response = await inject('GET', target, { authorization: bridged.authorization, date: bridged.date });
        expect(response.statusCode).toBe(200);
        expect(seen.at(-1)).toEqual({ url: target, authorization: bridged.authorization });
    });

    it('accepts the scheme in any case', async () => {
        const bridged = bridgeCloudBearer('POST', '/api/content/his/order', `bEaReR ${KEY_ID}.${SECRET}`);
        expect((await inject('POST', '/api/content/his/order', { authorization: bridged.authorization, date: bridged.date })).statusCode).toBe(200);
    });

    it('fails verification with a wrong secret, an unknown key, another target or another method', async () => {
        const wrong = bridgeCloudBearer('GET', '/api/content/his/order', `Bearer ${KEY_ID}.not-the-secret`);
        expect((await inject('GET', '/api/content/his/order', { authorization: wrong.authorization, date: wrong.date })).statusCode).toBe(401);

        // Here the lookup's error surfaces as it is; the core's chain answers 401 (cloudTunnel.e2e).
        const unknown = bridgeCloudBearer('GET', '/api/content/his/order', `Bearer ${'f'.repeat(24)}.${SECRET}`);
        expect((await inject('GET', '/api/content/his/order', { authorization: unknown.authorization, date: unknown.date })).statusCode).not.toBe(200);

        const right = bridgeCloudBearer('GET', '/api/content/his/order', `Bearer ${KEY_ID}.${SECRET}`);
        expect((await inject('GET', '/api/content/his/invoice', { authorization: right.authorization, date: right.date })).statusCode).toBe(401);
        expect((await inject('POST', '/api/content/his/order', { authorization: right.authorization, date: right.date })).statusCode).toBe(401);
    });

    it('covers its own date, which expires after 300 s like any signed date', async () => {
        const stale = bridgeCloudBearer('GET', '/api/content/his/order', `Bearer ${KEY_ID}.${SECRET}`, Date.now() - 301_000);
        expect(stale.date).toBe(new Date(Date.now() - 301_000).toUTCString());
        expect((await inject('GET', '/api/content/his/order', { authorization: stale.authorization, date: stale.date })).statusCode).toBe(400);

        const fresh = bridgeCloudBearer('GET', '/api/content/his/order', `Bearer ${KEY_ID}.${SECRET}`);
        expect((await inject('GET', '/api/content/his/order', { authorization: fresh.authorization, date: 'Mon, 12 Oct 2026 10:00:00 GMT' })).statusCode).not.toBe(200);
    });

    it.each([
        ['no header', undefined],
        ['an empty header', ''],
        ['a session token', 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJpZCI6IngifQ.c2lnbmF0dXJl'],
        ['a finished signature', `Signature keyId="${KEY_ID}",algorithm="hmac-sha256",headers="(request-target) host date",signature="AAAA"`],
        ['Basic', 'Basic YWRtaW46c2VjcmV0'],
        ['an uppercase key id', `Bearer ${KEY_ID.toUpperCase()}.${SECRET}`],
        ['a typed key id', `Bearer Content__system__userApiKeys.${KEY_ID}.${SECRET}`],
        ['no secret', `Bearer ${KEY_ID}.`],
        ['a secret with a space', `Bearer ${KEY_ID}.a b`],
        ['a secret over 256 characters', `Bearer ${KEY_ID}.${'a'.repeat(257)}`],
        ['two spaces after the scheme', `Bearer  ${KEY_ID}.${SECRET}`],
    ])('refuses %s', (_label, authorization) => {
        expect(bridgeCloudBearer('GET', '/api/users/info', authorization)).toBeUndefined();
    });
});
