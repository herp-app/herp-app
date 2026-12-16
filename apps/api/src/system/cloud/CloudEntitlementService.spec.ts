import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { CLOUD_JWK_THUMBPRINT_VECTOR } from 'herp-core/cloud';
import type { CloudInstanceId, ICloudEntitlementClaims, ICloudEntitlementGrant } from 'herp-core/cloud';
import { TestEntitlementSigner } from '../../../test/stubCloudApi.js';
import { ManualScheduler } from '../../../test/manualScheduler.js';
import { CloudApiError } from './CloudApiClient.js';
import { CloudClock } from './cloudClock.js';
import CloudEntitlementService, { CLOUD_ENTITLEMENT_TIMING } from './CloudEntitlementService.js';
import CloudStateStore from './CloudStateStore.js';

/**
 * @file Spec of the entitlement the core holds: its states from the first refresh over grace to
 * expiry, and when a grant is kept or dropped.
 */

const INSTANCE: CloudInstanceId = 'Instance.6acdbad5d35ae2c62c534ca9';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Answer = ICloudEntitlementGrant | Error;

describe('CloudEntitlementService', () => {
    let mongoServer: MongoMemoryServer;
    let store: CloudStateStore;
    const signer = new TestEntitlementSigner();

    let scheduler: ManualScheduler;
    let answers: Array<Answer>;
    let reported: Array<number | undefined>;
    let gate: Promise<void> | undefined;
    let countUsers: () => Promise<number>;
    let heard: Array<string>;
    let warnings: Array<string>;
    let service: CloudEntitlementService;

    /** A grant as cloud-api signs it, issued now on the cloud's clock. */
    const grant = (overrides: Partial<ICloudEntitlementClaims> = {}): ICloudEntitlementGrant => {
        const iat = Math.floor(scheduler.now() / 1000);
        return { token: signer.sign({ sub: INSTANCE, accountId: 'acct_his', slug: 'his-print', iat, exp: iat + 7 * 24 * 60 * 60, features: { relay: true, seats: 25 }, ...overrides }) };
    };

    const refused = (status: number, code?: ConstructorParameters<typeof CloudApiError>[1]['code'], retryAfterSeconds?: number): CloudApiError =>
        new CloudApiError(`cloud-api answered ${status}.`, { status, ...(code ? { code } : {}), ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}) });

    const status = async () => (await service.read()).status;

    /** Advances the clock and waits for what the timers started. */
    const advance = async (ms: number): Promise<void> => {
        scheduler.advance(ms);
        await service.settled();
    };

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
        store = new CloudStateStore();
        store.init();
    });

    beforeEach(async () => {
        await store.update({
            identity: { instanceId: INSTANCE, publicJwk: { ...CLOUD_JWK_THUMBPRINT_VECTOR.jwk }, kid: CLOUD_JWK_THUMBPRINT_VECTOR.thumbprint, createdAt: '2026-10-15T11:00:00.000Z' },
            pairing: { slug: 'his-print', accountId: 'acct_his', accountName: 'HIS Print & Service', label: 'herp live', pairedAt: '2026-10-15T11:00:00.000Z' },
        });
        scheduler = new ManualScheduler();
        answers = [];
        reported = [];
        gate = undefined;
        heard = [];
        warnings = [];
        countUsers = async () => 7;
        service = new CloudEntitlementService({
            store,
            anchor: { keys: signer.keys },
            fetch: async (activeUsers) => {
                reported.push(activeUsers);
                await gate;
                const answer = answers.shift() ?? grant();
                if (answer instanceof Error) {
                    throw answer;
                }
                return answer;
            },
            clock: new CloudClock(scheduler.now),
            now: scheduler.now,
            scheduler,
            random: () => 0.5,
            countActiveUsers: () => countUsers(),
            listener: {
                granted: () => heard.push('granted'),
                revoked: () => heard.push('revoked'),
                instanceUnknown: () => { heard.push('instance-unknown'); },
            },
            warn: (message) => warnings.push(message),
        });
    });

    afterEach(async () => {
        service.stop();
        await service.settled();
        await Mongoose.connection.collection('_herp_cloud').deleteMany({});
    });

    afterAll(async () => {
        await Mongoose.disconnect();
        await mongoServer.stop();
    });

    describe('states', () => {
        it('holds nothing before the first refresh', async () => {
            expect(await status()).toEqual({ state: 'none' });
        });

        it('is valid after a refresh, with the verified features and the user count reported', async () => {
            await service.start('claim');

            expect(await status()).toEqual({
                state: 'valid',
                features: { relay: true, seats: 25 },
                validUntil: new Date(scheduler.now() + 7 * DAY).toISOString(),
                refreshedAt: new Date(scheduler.now()).toISOString(),
                lastAttemptAt: new Date(scheduler.now()).toISOString(),
            });
            expect(reported).toEqual([7]);
            expect((await store.load()).activeUsers).toBe(7);
            expect(heard).toEqual(['granted']);
        });

        it('falls to grace once refreshes have failed for two hours, and keeps the features', async () => {
            await service.start('claim');
            answers.push(new CloudApiError('cloud-api at http://127.0.0.1:1 cannot be reached (ECONNREFUSED).'), refused(503, 'service-unavailable'));

            await advance(HOUR);
            expect((await status()).state).toBe('valid');
            await advance(HOUR + 1);

            expect(await status()).toMatchObject({ state: 'grace', features: { relay: true, seats: 25 }, lastError: expect.stringMatching(/service-unavailable/) });
        });

        it('expires at exp on the corrected clock, while the installation carries on', async () => {
            await service.start('claim');
            service.stop();

            scheduler.advance(7 * DAY - MINUTE);
            expect((await status()).state).toBe('grace');
            scheduler.advance(MINUTE);

            expect(await status()).toMatchObject({ state: 'expired', features: { relay: true, seats: 25 } });
        });

        it('keeps the grant held when the cloud sends one that does not verify, so its grace still runs', async () => {
            await service.start('claim');
            const held = (await store.load()).entitlement?.token;
            // Signed with a key this core's anchor does not know, as after a signing-key rotation.
            const foreign = new TestEntitlementSigner();
            const iat = Math.floor(scheduler.now() / 1000);
            answers.push({ token: foreign.sign({ sub: INSTANCE, accountId: 'acct_his', slug: 'his-print', iat, exp: iat + 7 * 24 * 60 * 60, features: { relay: true } }) });

            await service.refresh('reconnect');

            expect((await store.load()).entitlement?.token).toBe(held);
            expect(await status()).toMatchObject({ state: 'valid', features: { relay: true, seats: 25 }, lastError: expect.stringMatching(/cannot verify/) });
            expect(heard).toEqual(['granted']);

            service.stop();
            scheduler.advance(2 * HOUR + 1);
            expect((await status()).state).toBe('grace');
            scheduler.advance(7 * DAY);
            expect((await status()).state).toBe('expired');
        });

        it('stays without a grant when the first one the cloud sends does not verify', async () => {
            answers.push({ token: new TestEntitlementSigner().sign({ sub: INSTANCE, accountId: 'acct_his', slug: 'his-print', iat: 1, exp: 2, features: {} }) });

            await service.start('claim');

            expect((await store.load()).entitlement?.token).toBeUndefined();
            expect(await status()).toEqual(expect.objectContaining({ state: 'none', lastError: expect.stringMatching(/cannot verify/) }));
            expect(heard).toEqual([]);
        });

        it('is invalid while revoked, refreshes on, and comes back when reinstated', async () => {
            await service.start('claim');
            answers.push(refused(403, 'instance-revoked'));

            await service.refresh('reconnect');
            expect(await status()).toMatchObject({ state: 'invalid', lastError: expect.stringMatching(/revoked/) });
            expect(heard).toEqual(['granted', 'revoked']);
            expect(scheduler.pendingDelays()).toEqual([HOUR]);

            await advance(HOUR);
            expect((await status()).state).toBe('valid');
            expect((await store.load()).entitlement?.revoked).toBeUndefined();
        });

        it('tells the listener when the cloud no longer knows the instance, and only on that code', async () => {
            await service.start('claim');
            answers.push(refused(404, 'not-found'), refused(404, 'instance-unknown'));

            await service.refresh('reconnect');
            expect(heard).toEqual(['granted']);
            await service.refresh('reconnect');

            expect(heard).toEqual(['granted', 'instance-unknown']);
            expect(await status()).toMatchObject({ state: 'valid', lastError: 'herp Cloud no longer knows this instance.' });
        });

        it('refuses a grant older than the one held', async () => {
            await service.start('claim');
            const held = (await store.load()).entitlement?.token;
            answers.push(grant({ iat: Math.floor(scheduler.now() / 1000) - 100 }));

            await service.refresh('reconnect');

            const entitlement = (await store.load()).entitlement;
            expect(entitlement?.token).toBe(held);
            expect(entitlement?.lastError).toMatch(/older entitlement/);
        });

        it('takes over a renamed address from the grant', async () => {
            answers.push(grant({ slug: 'his-neu' }));
            await service.start('claim');
            expect((await store.load()).pairing?.slug).toBe('his-neu');
        });

        it('leaves the user count out when counting fails', async () => {
            await service.start('claim');
            countUsers = async () => { throw new Error('no database'); };

            await service.refresh('reconnect');

            expect(reported).toEqual([7, undefined]);
            expect((await store.load()).activeUsers).toBeUndefined();
        });
    });

    describe('timing', () => {
        it('refreshes hourly, give or take five minutes', async () => {
            await service.start('claim');
            expect(scheduler.pendingDelays()).toEqual([HOUR]);

            await advance(HOUR);
            expect(reported).toHaveLength(2);
            expect(scheduler.pendingDelays()).toEqual([HOUR]);
        });

        it('spreads the hourly refresh by the jitter', async () => {
            const delays: Array<number> = [];
            for (const random of [0, 0.999999]) {
                const own = new ManualScheduler();
                const jittered = new CloudEntitlementService({
                    store, anchor: { keys: signer.keys }, fetch: async () => grant(), clock: new CloudClock(own.now), now: own.now, scheduler: own, random: () => random, countActiveUsers: async () => 1,
                });
                await jittered.start();
                delays.push(...own.pendingDelays());
                jittered.stop();
            }
            const { refreshJitterMs } = CLOUD_ENTITLEMENT_TIMING;
            expect(delays[0]).toBe(HOUR - refreshJitterMs);
            expect(delays[1]).toBeGreaterThan(HOUR + refreshJitterMs - 2);
            expect(delays[1]).toBeLessThanOrEqual(HOUR + refreshJitterMs);
        });

        it('waits for Retry-After when rate limited and leaves the state untouched', async () => {
            await service.start('claim');
            const before = (await store.load()).entitlement;
            answers.push(refused(429, 'rate-limited', 120));

            await service.refresh('reconnect');

            expect((await store.load()).entitlement).toEqual(before);
            expect(scheduler.pendingDelays()).toEqual([120 * 1000]);
        });

        it('fetches at once for a push after another fetch, and spaces further pushes ten seconds from it, folding a burst into one', async () => {
            await service.start('claim');
            scheduler.advance(2000);

            // The claim's fetch does not hold the push back: what it announces may have changed since.
            await service.refresh('push');
            expect(reported).toHaveLength(2);

            scheduler.advance(3000);
            await service.refresh('push');
            scheduler.advance(1000);
            await service.refresh('push');
            expect(reported).toHaveLength(2);
            expect(scheduler.pendingDelays()).toEqual([6000, HOUR - 4000]);

            await advance(6000);
            expect(reported).toHaveLength(3);
            expect(scheduler.pendingDelays()).toEqual([HOUR]);

            // The spacing runs from the last fetch a push asked for, whatever fetched since.
            scheduler.advance(4000);
            await service.refresh('reconnect');
            await service.refresh('push');
            expect(reported).toHaveLength(4);
            expect(scheduler.pendingDelays()).toEqual([6000, HOUR]);
            await advance(6000);
            expect(reported).toHaveLength(5);
        });

        it('fetches after every connect, but at most once a minute', async () => {
            await service.start('claim');
            scheduler.advance(1000);

            await service.refresh('connect');
            scheduler.advance(29 * 1000);
            await service.refresh('connect');
            expect(reported).toHaveLength(1);

            await advance(30 * 1000);
            expect(reported).toHaveLength(2);

            scheduler.advance(61 * 1000);
            await service.refresh('connect');
            expect(reported).toHaveLength(3);
        });

        it('serves a deferred connect with the fetch a push asks for', async () => {
            await service.start('claim');
            scheduler.advance(1000);
            await service.refresh('connect');
            expect(scheduler.pendingDelays()[0]).toBe(59 * 1000);

            await service.refresh('push');

            expect(reported).toHaveLength(2);
            expect(scheduler.pendingDelays()).toEqual([HOUR]);
        });

        it('moves a deferred connect forward for a push that waits for its spacing', async () => {
            await service.start('claim');
            await service.refresh('push');
            scheduler.advance(1000);
            await service.refresh('connect');
            expect(scheduler.pendingDelays()[0]).toBe(59 * 1000);

            await service.refresh('push');

            expect(scheduler.pendingDelays()[0]).toBe(9 * 1000);
            await advance(9 * 1000);
            expect(reported).toHaveLength(3);
            expect(scheduler.pendingDelays()).toEqual([HOUR]);
        });

        it('runs one fetch at a time, folding asks during it into one more', async () => {
            await service.start('claim');
            let release: () => void = () => undefined;
            gate = new Promise<void>((resolve) => { release = resolve; });

            const first = service.refresh('reconnect');
            const asks = [service.refresh('reconnect'), service.refresh('timer'), service.refresh('reconnect')];
            release();
            await Promise.all([first, ...asks]);

            expect(reported).toHaveLength(3);
        });

        it('writes nothing a fetch brings after stop, and schedules nothing', async () => {
            let release: () => void = () => undefined;
            gate = new Promise<void>((resolve) => { release = resolve; });
            const fetching = service.start('claim');

            service.stop();
            release();
            await fetching;

            expect((await store.load()).entitlement).toBeUndefined();
            expect(scheduler.pendingDelays()).toEqual([]);
            await service.refresh('reconnect');
            expect(reported).toHaveLength(1);
        });
    });
});
