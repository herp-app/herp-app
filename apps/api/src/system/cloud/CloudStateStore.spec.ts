import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { CLOUD_JWK_THUMBPRINT_VECTOR } from 'herp-core/cloud';
import type { ICloudConnectPairing } from 'herp-core';
import CloudStateStore from './CloudStateStore.js';
import type { CloudStateChanges, ICloudIdentityRecord } from './CloudStateStore.js';

/**
 * @file Spec of the store that keeps Cloud Connect's state in one singleton document.
 */

const IDENTITY: ICloudIdentityRecord = {
    instanceId: 'Instance.6acdbad5d35ae2c62c534ca9',
    publicJwk: { ...CLOUD_JWK_THUMBPRINT_VECTOR.jwk },
    kid: CLOUD_JWK_THUMBPRINT_VECTOR.thumbprint,
    createdAt: '2026-10-15T12:00:00.000Z',
};

const PAIRING: ICloudConnectPairing = {
    slug: 'his',
    accountId: 'acct_1',
    accountName: 'HIS Print & Service',
    label: 'herp live',
    pairedAt: '2026-10-15T12:01:00.000Z',
};

describe('CloudStateStore', () => {
    let mongoServer: MongoMemoryServer;
    let store: CloudStateStore;

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
        store = new CloudStateStore();
        store.init();
    });

    afterEach(async () => {
        await Mongoose.connection.collection('_herp_cloud').deleteMany({});
    });

    afterAll(async () => {
        await Mongoose.disconnect();
        await mongoServer.stop();
    });

    it('is empty before anything was kept', async () => {
        expect(await store.load()).toEqual({});
    });

    it('keeps everything in one singleton document of _herp_cloud', async () => {
        await store.update({ identity: IDENTITY });
        await store.update({ pairing: PAIRING, activeUsers: 12 });
        const docs = await Mongoose.connection.collection('_herp_cloud').find({}).toArray();
        expect(docs).toHaveLength(1);
        expect(docs[0]._id).toBe('cloud');
        expect(await store.load()).toEqual({ identity: IDENTITY, pairing: PAIRING, activeUsers: 12 });
    });

    it('replaces the parts named, removes the parts set to null and keeps the rest', async () => {
        await store.update({ identity: IDENTITY, pairing: PAIRING, entitlement: { token: 'a.b.c', refreshedAt: PAIRING.pairedAt } });
        const state = await store.update({ entitlement: { lastAttemptAt: PAIRING.pairedAt, lastError: 'cloud-api did not answer' }, pairing: null });
        expect(state).toEqual({ identity: IDENTITY, entitlement: { lastAttemptAt: PAIRING.pairedAt, lastError: 'cloud-api did not answer' } });
    });

    it('makes one database marker and keeps it, even for callers racing for it', async () => {
        const markers = await Promise.all([store.ensureDbMarker(), store.ensureDbMarker(), store.ensureDbMarker()]);
        expect(new Set(markers).size).toBe(1);
        expect(markers[0]).toMatch(/^[0-9a-f]{64}$/);
        await store.update({ identity: IDENTITY });
        expect(await store.ensureDbMarker()).toBe(markers[0]);
    });

    it('forgets the pairing with everything that came with it, but keeps the identity and the marker', async () => {
        const marker = await store.ensureDbMarker();
        await store.update({
            identity: IDENTITY,
            pairing: PAIRING,
            entitlement: { token: 'a.b.c', revoked: false },
            activeUsers: 3,
            instanceUnknown: { since: PAIRING.pairedAt, lastAt: PAIRING.pairedAt, count: 1 },
        });
        expect(await store.clearPairing()).toEqual({ dbMarker: marker, identity: IDENTITY });
    });

    it('refuses what its schema does not know instead of dropping it', async () => {
        const changes = { pairing: { ...PAIRING, tenant: 'his' } } as unknown as CloudStateChanges;
        await expect(store.update(changes)).rejects.toThrow();
    });
});
