import { generateKeyPairSync } from 'node:crypto';
import * as Fs from 'node:fs';
import * as Os from 'node:os';
import * as Path from 'node:path';
import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { SystemLogVariant } from 'herp-types';
import type { CloudInstanceId } from 'herp-types/cloud';
import { claimRequestProblems, thumbprintOf } from '../../../test/cloudContract.js';
import { StubCloudApi } from '../../../test/stubCloudApi.js';
import type { IStubCloudRequest } from '../../../test/stubCloudApi.js';
import { ManualScheduler } from '../../../test/manualScheduler.js';
import type { ICloudAnchorResolution } from './cloudAnchor.js';
import CloudConnectService, { CLOUD_INSTANCE_UNKNOWN_FORGET } from './CloudConnectService.js';
import type { ICloudConnectServiceOptions } from './CloudConnectService.js';
import { CloudConnectError } from './cloudErrors.js';
import CloudIdentityService from './CloudIdentityService.js';
import CloudStateStore from './CloudStateStore.js';

/**
 * @file Specs of Cloud Connect's orchestrator against a stub cloud-api: pairing, disconnect, a lost
 * key, an instance the cloud no longer knows, the operator's tunnel switch, boot and reconnect.
 */

const HOUR = 60 * 60 * 1000;
const CODE = '7K3M-Q9WX-T2VR';
const SECOND_CODE = 'H4ND-8BRQ-5ZTW';
const UNKNOWN_CODE = 'The pairing code is unknown, expired or used.';

/** What `promise` was refused with. */
async function refusalOf(promise: Promise<unknown>): Promise<CloudConnectError> {
    try {
        await promise;
    } catch (error) {
        expect(error).toBeInstanceOf(CloudConnectError);
        return error as CloudConnectError;
    }
    throw new Error('The action was not refused.');
}

/** The instance a request's token named. */
function instanceOf(request: IStubCloudRequest | undefined): CloudInstanceId | undefined {
    return request?.claims?.sub;
}

/** The thumbprint of the key a claim carried. */
function claimedKidOf(request: IStubCloudRequest): string {
    const body = request.body as { publicKey: Parameters<typeof thumbprintOf>[0] };
    return thumbprintOf(body.publicKey);
}

/**
 * The orchestrator against a stub cloud-api: the stub answers what each case chooses (by default a
 * pairing for `his-print` and a grant for the instance the token names) and records what the core
 * sent; how the cloud decides is not this spec's concern.
 */
describe('CloudConnectService', () => {
    let mongoServer: MongoMemoryServer;
    let store: CloudStateStore;
    let cloud: StubCloudApi;
    let scheduler: ManualScheduler;
    let root: string;
    let keyPath: string;
    let identity: CloudIdentityService;
    let logs: Array<{ message: string; variant: SystemLogVariant }>;
    let service: CloudConnectService;

    const create = (options: Partial<ICloudConnectServiceOptions> = {}): CloudConnectService => new CloudConnectService({
        store,
        identity,
        anchor: { anchor: cloud.anchor(), problems: [] },
        version: () => '0.8.6',
        now: scheduler.now,
        scheduler,
        random: () => 0.5,
        countActiveUsers: async () => 3,
        log: (message, variant) => logs.push({ message, variant }),
        ...options,
    });

    const paired = async (): Promise<void> => {
        await service.claim(CODE, 'herp live');
    };

    /** The instance id the first claim spoke for. */
    const claimedInstance = (): CloudInstanceId | undefined => instanceOf(cloud.requestsTo('claim')[0]);

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
        store = new CloudStateStore();
        store.init();
        cloud = await StubCloudApi.start({ now: () => scheduler.now() });
    });

    beforeEach(() => {
        scheduler = new ManualScheduler();
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'cloud-connect-connect-'));
        keyPath = Path.join(root, 'keys', 'cloud', 'instance.pem');
        identity = new CloudIdentityService({ store, keyPath, warn: () => undefined });
        logs = [];
        cloud.reset();
        service = create();
    });

    afterEach(async () => {
        service.stop();
        Fs.rmSync(root, { recursive: true, force: true });
        await Mongoose.connection.collection('_herp_cloud').deleteMany({});
    });

    afterAll(async () => {
        await cloud.close();
        await Mongoose.disconnect();
        await mongoServer.stop();
    });

    describe('before a pairing', () => {
        it('is available and dormant: no identity, no request, no timer', async () => {
            await service.start();

            expect(await service.getStatus(true)).toEqual({
                available: true,
                problems: [],
                canManage: true,
                identity: 'none',
                entitlement: { state: 'none' },
                tunnel: { enabled: true, state: 'idle', since: new Date(scheduler.now()).toISOString(), inFlight: 0 },
                clockOffsetMs: {},
            });
            expect(cloud.requests).toHaveLength(0);
            expect(scheduler.pendingDelays()).toEqual([]);
            expect(Fs.existsSync(keyPath)).toBe(false);
        });

        it('says why it cannot take part without an anchor or a version, and refuses to pair', async () => {
            const problem = 'This core carries no herp Cloud signing key yet.';
            const noAnchor = create({ anchor: { problems: [problem] } satisfies ICloudAnchorResolution });
            const noVersion = create({ version: () => undefined });

            expect(await noAnchor.getStatus(false)).toMatchObject({ available: false, problems: [problem], canManage: false });
            expect(await refusalOf(noAnchor.claim(CODE, 'herp live'))).toMatchObject({ statusCode: 503, code: 'unavailable', message: problem });
            expect((await noVersion.getStatus(true)).available).toBe(false);
            expect(await refusalOf(noVersion.claim(CODE, 'herp live'))).toMatchObject({ statusCode: 503, code: 'unavailable' });
            expect(cloud.requests).toHaveLength(0);
        });
    });

    describe('claim', () => {
        it('pairs, fetches the first grant with the user count and refreshes hourly from then on', async () => {
            await paired();

            const status = await service.getStatus(true);
            expect(status).toMatchObject({
                available: true,
                identity: 'ready',
                instanceId: claimedInstance(),
                pairing: { slug: 'his-print', accountId: 'acct_his', accountName: 'HIS Print & Service', label: 'herp live', pairedAt: new Date(scheduler.now()).toISOString() },
                entitlement: { state: 'valid', features: { relay: true, seats: 25 } },
                activeUsers: 3,
            });
            expect(cloud.requests.map((request) => request.route)).toEqual(['claim', 'entitlements']);
            const [claim, refresh] = cloud.requests;
            expect(claimRequestProblems(claim.body)).toEqual([]);
            expect(claim.body).toMatchObject({ code: CODE, label: 'herp live' });
            expect(refresh.url).toBe('/v1/instances/me/entitlements?activeUsers=3');
            expect(instanceOf(refresh)).toBe(claimedInstance());
            expect(scheduler.pendingDelays()).toEqual([HOUR]);
            expect(logs).toEqual([{ message: 'Paired with herp Cloud: account HIS Print & Service, address his-print.', variant: 'success' }]);
        });

        it('keeps the pairing when the first grant fails, and leaves the grant to the next refresh', async () => {
            cloud.answerNext('entitlements', { status: 503, code: 'service-unavailable', retryAfterSeconds: 5 });
            await paired();

            expect(await service.getStatus(true)).toMatchObject({ pairing: { slug: 'his-print' }, entitlement: { state: 'none', lastError: expect.stringMatching(/service-unavailable/) } });
        });

        it('passes on a refused code readably and changes nothing but the identity', async () => {
            cloud.answerNext('claim', { code: 'pairing-code-invalid', message: UNKNOWN_CODE });
            const refusal = await refusalOf(service.claim('ZZZZ-ZZZZ-ZZZZ', 'herp live'));

            expect(refusal).toMatchObject({ statusCode: 400, code: 'pairing-code-invalid', message: expect.stringMatching(/unknown, expired or already used/) });
            const state = await store.load();
            expect(state.pairing).toBeUndefined();
            expect(state.identity).toBeDefined();
        });

        it('refuses a second pairing until disconnected', async () => {
            await paired();

            expect(await refusalOf(service.claim(SECOND_CODE, 'herp live'))).toMatchObject({ statusCode: 409, code: 'already-paired' });
            expect(cloud.requestsTo('claim')).toHaveLength(1);
        });

        it('runs one action at a time', async () => {
            const first = service.claim(CODE, 'herp live');

            expect(await refusalOf(service.claim(CODE, 'herp live'))).toMatchObject({ statusCode: 409, code: 'busy' });
            await first;
        });

        it("shows a cloud clock beyond the protocol limit as a problem when the claim's token is refused", async () => {
            cloud.clockOffsetMs = -20 * 60 * 1000;
            cloud.answerNext('claim', { code: 'token-expired' });

            expect(await refusalOf(service.claim(CODE, 'herp live'))).toMatchObject({ statusCode: 502, code: 'token-expired' });
            expect((await service.getStatus(true)).problems).toEqual([expect.stringMatching(/^cloud-api's clock is 20 minutes behind/)]);
        });
    });

    describe('disconnect', () => {
        it('tells the cloud, forgets the pairing and keeps the identity, so a new code pairs it again under its id and address', async () => {
            await paired();
            const instanceId = claimedInstance();

            await service.disconnect();

            const status = await service.getStatus(true);
            expect(status).toMatchObject({ identity: 'ready', instanceId, entitlement: { state: 'none' } });
            expect(status.pairing).toBeUndefined();
            expect(status.activeUsers).toBeUndefined();
            const [told] = cloud.requestsTo('disconnect');
            expect(told).toMatchObject({ method: 'DELETE', status: 204 });
            expect(instanceOf(told)).toBe(instanceId);
            expect(scheduler.pendingDelays()).toEqual([]);
            expect(logs.at(-1)).toEqual({ message: 'Disconnected from herp Cloud (his-print).', variant: 'info' });

            await service.claim(SECOND_CODE, 'herp live');
            expect(await service.getStatus(true)).toMatchObject({ instanceId, pairing: { slug: 'his-print' } });
            // The same instance claims again with the same key.
            const [first, second] = cloud.requestsTo('claim');
            expect(instanceOf(second)).toBe(instanceId);
            expect(claimedKidOf(second)).toBe(claimedKidOf(first));
            expect(second.body).toMatchObject({ code: SECOND_CODE });
        });

        it('keeps the pairing and its refreshes when the cloud cannot be told', async () => {
            await paired();
            cloud.answerNext('disconnect', { status: 503, code: 'service-unavailable', retryAfterSeconds: 7 });

            expect(await refusalOf(service.disconnect())).toMatchObject({ statusCode: 503, code: 'service-unavailable', retryAfterSeconds: 7 });
            expect((await service.getStatus(true)).pairing).toBeDefined();
            expect(scheduler.pendingDelays()).toEqual([HOUR]);
        });

        it('forgets the pairing when the cloud no longer knows the instance anyway', async () => {
            await paired();
            cloud.answerNext('disconnect', { code: 'instance-unknown' });

            await service.disconnect();

            expect((await service.getStatus(true)).pairing).toBeUndefined();
        });

        it('ignores what the cloud says about the instance while it disconnects', async () => {
            await paired();
            cloud.beforeAnswering('disconnect', () => service.noteInstanceUnknown());

            await service.disconnect();

            expect(logs.map((log) => log.message)).toEqual([expect.stringMatching(/^Paired/), 'Disconnected from herp Cloud (his-print).']);
            expect((await store.load()).instanceUnknown).toBeUndefined();
        });

        it('is refused when not paired', async () => {
            expect(await refusalOf(service.disconnect())).toMatchObject({ statusCode: 409, code: 'not-paired' });
        });
    });

    describe('a lost key', () => {
        it('shows key-missing, forgets the pairing locally without a call, and pairs again under the same id with a new key', async () => {
            await paired();
            const instanceId = claimedInstance();
            const keyThumbprint = claimedKidOf(cloud.requestsTo('claim')[0]);
            Fs.rmSync(keyPath);

            const broken = await service.getStatus(true);
            expect(broken).toMatchObject({ available: true, identity: 'key-missing', tunnel: { state: 'stopped', reason: 'identity' } });
            expect(broken.problems).toEqual([expect.stringMatching(/instance key .* is missing/)]);

            const calls = cloud.requests.length;
            await service.disconnect();
            expect(cloud.requests).toHaveLength(calls);
            expect((await service.getStatus(true)).pairing).toBeUndefined();
            expect(logs.at(-1)).toMatchObject({ variant: 'warning', message: expect.stringMatching(/forgotten on this server only/) });

            // The operator disconnects the instance in herp Cloud and issues a new code.
            await service.claim(SECOND_CODE, 'herp live');

            expect(await service.getStatus(true)).toMatchObject({ identity: 'ready', instanceId, pairing: { slug: 'his-print' }, entitlement: { state: 'valid' } });
            const again = cloud.requestsTo('claim')[1];
            expect(instanceOf(again)).toBe(instanceId);
            expect(claimedKidOf(again)).not.toBe(keyThumbprint);
            expect(claimRequestProblems(again.body)).toEqual([]);
        });

        it('refuses to disconnect over a foreign key file', async () => {
            await paired();
            Fs.rmSync(keyPath);
            Fs.writeFileSync(keyPath, generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });

            expect((await service.getStatus(true)).available).toBe(false);
            expect(await refusalOf(service.disconnect())).toMatchObject({ statusCode: 409, code: 'identity' });
        });

        it('takes up no pairing at boot without its key', async () => {
            await paired();
            Fs.rmSync(keyPath);
            const calls = cloud.requests.length;

            const restarted = create();
            await restarted.start();

            expect(cloud.requests).toHaveLength(calls);
            restarted.stop();
        });
    });

    describe('the cloud no longer knows the instance', () => {
        it('keeps the pairing, stops the tunnel and says so', async () => {
            await paired();
            cloud.answerNext('entitlements', { code: 'instance-unknown' });

            await service.reconnect();

            const status = await service.getStatus(true);
            expect(status).toMatchObject({ pairing: { slug: 'his-print' }, tunnel: { state: 'stopped', reason: 'instance-unknown' } });
            expect(status.problems).toEqual([expect.stringMatching(/^herp Cloud has not known this instance since/)]);
            expect((await store.load()).instanceUnknown).toMatchObject({ count: 1 });
            expect(logs.at(-1)).toMatchObject({ variant: 'warning', message: expect.stringMatching(/no longer knows this instance/) });
            expect(scheduler.pendingDelays()).toEqual([HOUR]);
        });

        it('forgets the pairing only after repeated answers over at least a day', async () => {
            await paired();
            const { confirmations, afterMs } = CLOUD_INSTANCE_UNKNOWN_FORGET;

            for (let answer = 1; answer <= confirmations; answer++) {
                await service.noteInstanceUnknown();
            }
            expect((await store.load()).pairing).toBeDefined();

            scheduler.advance(afterMs - 1);
            await service.noteInstanceUnknown();
            expect((await store.load()).pairing).toBeDefined();

            scheduler.advance(1);
            await service.noteInstanceUnknown();
            const state = await store.load();
            expect(state.pairing).toBeUndefined();
            expect(state.instanceUnknown).toBeUndefined();
            expect(state.identity).toBeDefined();
            expect(logs.at(-1)).toMatchObject({ variant: 'warning', message: expect.stringMatching(/pairing \(his-print\) was forgotten/) });
        });

        it('ends with the next grant', async () => {
            await paired();
            await service.noteInstanceUnknown();

            await service.reconnect();

            expect((await store.load()).instanceUnknown).toBeUndefined();
            expect((await service.getStatus(true)).tunnel.state).toBe('idle');
        });
    });

    describe('the tunnel switch', () => {
        it('is on by default, and off is kept in the state and shown with its reason', async () => {
            await paired();
            expect((await service.getStatus(true)).tunnel).toMatchObject({ enabled: true });

            await service.setTunnelEnabled(false);

            expect((await store.load()).tunnelDisabled).toBe(true);
            expect((await service.getStatus(true)).tunnel).toMatchObject({ enabled: false, state: 'stopped', reason: 'disabled' });
            expect((await service.getStatus(true)).entitlement.state).toBe('valid');
            await service.setTunnelEnabled(true);
            expect((await store.load()).tunnelDisabled).toBeUndefined();
            expect((await service.getStatus(true)).tunnel).toMatchObject({ enabled: true });
        });

        it('keeps the switch when the pairing is forgotten', async () => {
            await paired();
            await service.setTunnelEnabled(false);
            await service.disconnect();
            expect((await store.load()).tunnelDisabled).toBe(true);
        });
    });

    describe('boot and reconnect', () => {
        it('takes up a pairing at boot with one refresh and the hourly timer', async () => {
            await paired();
            service.stop();
            const calls = cloud.requestsTo('entitlements').length;

            const restarted = create();
            await restarted.start();

            expect(cloud.requestsTo('entitlements')).toHaveLength(calls + 1);
            expect(scheduler.pendingDelays()).toEqual([HOUR]);
            restarted.stop();
        });

        it('refreshes at once on reconnect, and refuses it unpaired', async () => {
            expect(await refusalOf(service.reconnect())).toMatchObject({ statusCode: 409, code: 'not-paired' });

            await paired();
            await service.reconnect();

            expect(cloud.requestsTo('entitlements')).toHaveLength(2);
        });
    });
});
