import { generateKeyPairSync, randomBytes } from 'node:crypto';
import * as Net from 'node:net';
import type { AddressInfo } from 'node:net';
import * as Tls from 'node:tls';
import { CLOUD_PROTOCOL_VERSION } from 'herp-core/cloud';
import type { CloudInstanceId, ICloudFingerprint } from 'herp-core/cloud';
import { claimRequestProblems, instanceTokenProblems } from '../../../test/cloudContract.js';
import { StubCloudApi } from '../../../test/stubCloudApi.js';
import CloudApiClient, { CloudApiError } from './CloudApiClient.js';
import type { ICloudApiClientOptions } from './CloudApiClient.js';
import { CloudClock } from './cloudClock.js';
import { cloudJwkThumbprint, cloudPublicJwkOf } from './cloudKeys.js';
import { cloudCodeHash } from './cloudTokens.js';
import type { ICloudInstanceSigner } from './cloudTokens.js';

/**
 * @file Spec of the core's calls to cloud-api (claim, disconnect, entitlement): what is sent, how
 * refusals and broken answers are read.
 */

const CODE = '7K3M-Q9WX-T2VR';

/** An instance identity as `CloudIdentityService` hands it out, without the database and the key file. */
function testIdentity(): { signer: ICloudInstanceSigner; fingerprint: ICloudFingerprint } {
    const privateKey = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
    return {
        signer: {
            instanceId: `Instance.${randomBytes(12).toString('hex')}` as CloudInstanceId,
            kid: cloudJwkThumbprint(cloudPublicJwkOf(privateKey)),
            privateKey,
        },
        fingerprint: { db: randomBytes(32).toString('hex'), host: randomBytes(32).toString('hex') },
    };
}

/** Rejects with what `promise` throws, or fails when it does not. */
async function refusalOf(promise: Promise<unknown>): Promise<CloudApiError> {
    try {
        await promise;
    } catch (error) {
        expect(error).toBeInstanceOf(CloudApiError);
        return error as CloudApiError;
    }
    throw new Error('The call did not fail.');
}

/**
 * The client against a stub cloud-api that answers what each case chooses and records what the
 * client sent; what it sent is held against the public contract (`cloudContract.ts`).
 */
describe('CloudApiClient', () => {
    let cloud: StubCloudApi;
    let identity: { signer: ICloudInstanceSigner; fingerprint: ICloudFingerprint };
    let clock: CloudClock;

    const clientFor = (options: Partial<ICloudApiClientOptions> = {}): CloudApiClient => new CloudApiClient({
        anchor: cloud.anchor(),
        clock,
        identity: { signer: async () => identity.signer, fingerprint: async () => identity.fingerprint },
        version: () => '0.8.6',
        ...options,
    });

    /** The contract's word on a token the client sent to cloud-api. */
    const tokenProblems = (token: string | undefined, codeHash?: string): Array<string> =>
        instanceTokenProblems(token, { audience: 'api', publicJwk: cloudPublicJwkOf(identity.signer.privateKey), ...(codeHash !== undefined ? { codeHash } : {}) });

    beforeAll(async () => {
        cloud = await StubCloudApi.start();
    });

    beforeEach(() => {
        cloud.reset();
        identity = testIdentity();
        clock = new CloudClock();
    });

    afterAll(async () => {
        await cloud.close();
    });

    describe('claim', () => {
        it('sends exactly code, key, label and protocol, with a proof bound to the code, and reads the pairing', async () => {
            const pairing = await clientFor().claim(CODE, 'herp live');

            expect(pairing).toEqual({ slug: 'his-print', accountId: 'acct_his', accountName: 'HIS Print & Service' });
            const [request] = cloud.requestsTo('claim');
            expect(request.status).toBe(200);
            expect(request.headers['content-type']).toBe('application/json');
            expect(request.body).toEqual({ code: CODE, publicKey: cloudPublicJwkOf(identity.signer.privateKey), label: 'herp live', protocol: CLOUD_PROTOCOL_VERSION });
            expect(claimRequestProblems(request.body)).toEqual([]);
            expect(tokenProblems(request.token, cloudCodeHash(CODE))).toEqual([]);
            expect(request.claims).toMatchObject({ sub: identity.signer.instanceId, aud: 'api', cth: cloudCodeHash(CODE), ver: '0.8.6', fpr: identity.fingerprint });
        });

        it('may be sent again after a lost answer, each time with a fresh token', async () => {
            const first = await clientFor().claim(CODE, 'herp live');
            const again = await clientFor().claim(CODE, 'herp live');

            expect(again).toEqual(first);
            const [one, two] = cloud.requestsTo('claim');
            expect(one.claims?.jti).not.toBe(two.claims?.jti);
            expect(two.body).toEqual(one.body);
        });

        it('passes on the cloud refusal by its code', async () => {
            cloud.answerNext('claim', { code: 'pairing-code-invalid', message: 'The pairing code is unknown, expired or used.' });
            const refusal = await refusalOf(clientFor().claim('ZZZZ-ZZZZ-ZZZZ', 'herp live'));
            expect(refusal).toMatchObject({ status: 400, code: 'pairing-code-invalid', message: 'The pairing code is unknown, expired or used.' });
        });

        it('keeps a code it does not know by its status alone, and cuts an overlong message', async () => {
            cloud.answerNext('claim', { status: 409, body: { code: 'some-newer-code', message: 'x'.repeat(1_000) } });
            const refusal = await refusalOf(clientFor().claim(CODE, 'herp live'));
            expect(refusal.status).toBe(409);
            expect(refusal.code).toBeUndefined();
            expect(refusal.message).toHaveLength(300);
        });

        it('reads Retry-After of a rate-limited claim', async () => {
            cloud.answerNext('claim', { code: 'rate-limited', retryAfterSeconds: 30 });
            const refusal = await refusalOf(clientFor().claim(CODE, 'herp live'));
            expect(refusal).toMatchObject({ status: 429, code: 'rate-limited', retryAfterSeconds: 30 });
        });

        it('refuses an answer that is no pairing', async () => {
            cloud.answerNext('claim', { status: 200, body: { slug: 'Not A Slug', accountId: 'acct_his', accountName: 'HIS' } });
            const refusal = await refusalOf(clientFor().claim(CODE, 'herp live'));
            expect(refusal.status).toBe(200);
            expect(refusal.code).toBeUndefined();
        });

        it('refuses an answer above its size limit', async () => {
            cloud.answerNext('claim', { status: 200, body: { slug: 'x'.repeat(70 * 1024) } });
            const refusal = await refusalOf(clientFor().claim(CODE, 'herp live'));
            expect(refusal.message).toMatch(/more than/);
        });

        it('sends nothing without a core version', async () => {
            const refusal = await refusalOf(clientFor({ version: () => undefined }).claim(CODE, 'herp live'));
            expect(refusal.status).toBeUndefined();
            expect(cloud.requests).toHaveLength(0);
        });
    });

    describe("cloud-api's clock", () => {
        it('takes over a clock that runs behind from the Date header and sends a refused token once more, minted on it', async () => {
            cloud.clockOffsetMs = -3 * 60 * 1000;
            cloud.answerNext('claim', { code: 'token-expired' });

            await clientFor().claim(CODE, 'herp live');

            const [refused, again] = cloud.requestsTo('claim');
            expect([refused.code, again.status]).toEqual(['token-expired', 200]);
            expect(Math.abs((clock.offsets().api ?? 0) + 3 * 60 * 1000)).toBeLessThan(2000);
            // The second token is minted on cloud-api's clock, not on the local one.
            expect(Math.abs((again.claims?.iat ?? 0) - Math.floor(cloud.now() / 1000))).toBeLessThanOrEqual(2);
            expect((refused.claims?.iat ?? 0) - (again.claims?.iat ?? 0)).toBeGreaterThanOrEqual(3 * 60 - 2);
            expect(again.claims?.jti).not.toBe(refused.claims?.jti);
            expect(tokenProblems(again.token, cloudCodeHash(CODE))).toEqual([]);
        });

        it('sends a token-expired refusal on only once, even when the clock moved again', async () => {
            cloud.clockOffsetMs = -3 * 60 * 1000;
            cloud.answerNext('claim', { code: 'token-expired' });
            cloud.answerNext('claim', { code: 'token-expired' });

            expect(await refusalOf(clientFor().claim(CODE, 'herp live'))).toMatchObject({ status: 401, code: 'token-expired' });
            expect(cloud.requestsTo('claim')).toHaveLength(2);
        });

        it('takes over a clock ahead without a retry', async () => {
            cloud.clockOffsetMs = 30 * 1000;

            await clientFor().claim(CODE, 'herp live');

            expect(cloud.requestsTo('claim').map((request) => request.status)).toEqual([200]);
            expect(Math.abs((clock.offsets().api ?? 0) - 30 * 1000)).toBeLessThan(2000);
        });

        it('ignores a clock beyond the protocol limit, does not retry and says so', async () => {
            cloud.clockOffsetMs = -20 * 60 * 1000;
            cloud.answerNext('claim', { code: 'token-expired' });

            const refusal = await refusalOf(clientFor().claim(CODE, 'herp live'));

            expect(refusal).toMatchObject({ status: 401, code: 'token-expired' });
            expect(cloud.requestsTo('claim')).toHaveLength(1);
            expect(clock.offsets().api).toBeUndefined();
            expect(clock.problems()).toEqual([expect.stringMatching(/^cloud-api's clock is 20 minutes behind/)]);
        });
    });

    describe('entitlements and disconnect', () => {
        it('reports the user count only when it was counted, each time with a contract token', async () => {
            const client = clientFor();

            const counted = await client.fetchEntitlement(12);
            await client.fetchEntitlement();

            expect(counted.token.split('.')).toHaveLength(3);
            const [first, second] = cloud.requestsTo('entitlements');
            expect([first.url, second.url]).toEqual([
                '/v1/instances/me/entitlements?activeUsers=12',
                '/v1/instances/me/entitlements',
            ]);
            expect([...tokenProblems(first.token), ...tokenProblems(second.token)]).toEqual([]);
            expect(first.claims?.jti).not.toBe(second.claims?.jti);
        });

        it('refuses an answer that is no grant', async () => {
            cloud.answerNext('entitlements', { status: 200, body: { token: 'not a jwt' } });
            const refusal = await refusalOf(clientFor().fetchEntitlement());
            expect(refusal).toMatchObject({ status: 200 });
            expect(refusal.code).toBeUndefined();
        });

        it('reads Retry-After of a rate-limited refresh', async () => {
            cloud.answerNext('entitlements', { code: 'rate-limited', retryAfterSeconds: 60 });
            expect(await refusalOf(clientFor().fetchEntitlement())).toMatchObject({ status: 429, code: 'rate-limited', retryAfterSeconds: 60 });
        });

        it('disconnects with a fresh token each time, and passes on instance-unknown', async () => {
            const client = clientFor();

            await client.disconnect();
            cloud.answerNext('disconnect', { code: 'instance-unknown' });
            const again = await refusalOf(client.disconnect());

            expect(again).toMatchObject({ status: 404, code: 'instance-unknown' });
            const [first, second] = cloud.requestsTo('disconnect');
            expect(first).toMatchObject({ method: 'DELETE', url: '/v1/instances/me', status: 204 });
            expect(first.body).toBeUndefined();
            expect(tokenProblems(first.token)).toEqual([]);
            expect(first.claims?.jti).not.toBe(second.claims?.jti);
        });

        it('passes on instance-unknown and instance-revoked on a refresh', async () => {
            cloud.answerNext('entitlements', { code: 'instance-unknown' });
            cloud.answerNext('entitlements', { code: 'instance-revoked' });
            expect(await refusalOf(clientFor().fetchEntitlement())).toMatchObject({ status: 404, code: 'instance-unknown' });
            expect(await refusalOf(clientFor().fetchEntitlement())).toMatchObject({ status: 403, code: 'instance-revoked' });
        });
    });

    describe('transport', () => {
        it('reports an unreachable cloud-api without a status', async () => {
            const closed = Net.createServer();
            await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
            const port = (closed.address() as AddressInfo).port;
            await new Promise<void>((resolve) => closed.close(() => resolve()));

            const refusal = await refusalOf(clientFor({ anchor: { apiUrl: `http://127.0.0.1:${port}` } }).fetchEntitlement());

            expect(refusal.status).toBeUndefined();
            expect(refusal.message).toMatch(/cannot be reached \(ECONNREFUSED\)/);
        });

        it('gives up on a cloud-api that does not answer in time', async () => {
            const sockets: Array<Net.Socket> = [];
            const silent = Net.createServer((socket) => sockets.push(socket));
            await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
            try {
                const port = (silent.address() as AddressInfo).port;
                const refusal = await refusalOf(clientFor({ anchor: { apiUrl: `http://127.0.0.1:${port}` }, timeoutMs: 200 }).fetchEntitlement());
                expect(refusal.status).toBeUndefined();
                expect(refusal.message).toMatch(/did not answer within/);
            } finally {
                sockets.forEach((socket) => socket.destroy());
                await new Promise<void>((resolve) => silent.close(() => resolve()));
            }
        });

        it('checks certificates against the public CA bundle and always rejects an untrusted one', () => {
            const previous = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
            process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
            try {
                const agent = clientFor({ anchor: { apiUrl: 'https://api.cloud.herp.app' } }).httpsAgent;
                expect(agent.options.rejectUnauthorized).toBe(true);
                expect(agent.options.ca).toEqual([...Tls.rootCertificates]);
            } finally {
                if (previous === undefined) {
                    delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
                } else {
                    process.env.NODE_TLS_REJECT_UNAUTHORIZED = previous;
                }
            }
        });
    });
});
