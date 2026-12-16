import { generateKeyPairSync } from 'node:crypto';
import * as Fs from 'node:fs';
import * as Os from 'node:os';
import * as Path from 'node:path';
import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { CLOUD_INSTANCE_ID_PATTERN, isCloudPublicJwk } from 'herp-core/cloud';
import CloudIdentityService, { CloudIdentityError, HOST_MARKER_FILE } from './CloudIdentityService.js';
import CloudStateStore from './CloudStateStore.js';
import { cloudJwkThumbprint, cloudPublicJwkOf } from './cloudKeys.js';

/**
 * @file Spec of the instance identity: making, keeping and checking the instance id and its private
 * key file.
 */

/** The permission bits of a file's mode (its low nine), without the bitwise operators the linter forbids. */
const modeOf = (path: string): number => Fs.statSync(path).mode % 0o1000;

describe('CloudIdentityService', () => {
    let mongoServer: MongoMemoryServer;
    let store: CloudStateStore;
    let root: string;
    let keyPath: string;
    let warnings: Array<string>;
    let identity: CloudIdentityService;

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
        store = new CloudStateStore();
        store.init();
    });

    beforeEach(() => {
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'cloud-connect-identity-'));
        keyPath = Path.join(root, 'keys', 'cloud', 'instance.pem');
        warnings = [];
        identity = new CloudIdentityService({ store, keyPath, warn: (message) => warnings.push(message) });
    });

    afterEach(async () => {
        Fs.rmSync(root, { recursive: true, force: true });
        await Mongoose.connection.collection('_herp_cloud').deleteMany({});
    });

    afterAll(async () => {
        await Mongoose.disconnect();
        await mongoServer.stop();
    });

    it('has no identity and makes nothing before the first claim', async () => {
        expect(await identity.state()).toBe('none');
        expect(await identity.publicIdentity()).toBeUndefined();
        expect(Fs.existsSync(Path.dirname(keyPath))).toBe(false);
        await expect(identity.signer()).rejects.toMatchObject({ state: 'none' });
    });

    it('makes an instance id and a P-256 key on the first claim', async () => {
        const made = await identity.ensureForClaim();
        expect(made.instanceId).toMatch(new RegExp(CLOUD_INSTANCE_ID_PATTERN));
        expect(isCloudPublicJwk(made.publicJwk)).toBe(true);
        expect(made.publicJwk).not.toHaveProperty('d');
        expect(made.kid).toBe(cloudJwkThumbprint(made.publicJwk));
        expect(await identity.state()).toBe('ready');
        expect(await identity.publicIdentity()).toEqual(made);
        expect((await store.load()).identity).toMatchObject(made);
    });

    it('keeps the key in a 0600 file in a 0700 folder, written by rename', async () => {
        await identity.ensureForClaim();
        expect(modeOf(keyPath)).toBe(0o600);
        expect(modeOf(Path.dirname(keyPath))).toBe(0o700);
        expect(Fs.readdirSync(Path.dirname(keyPath))).toEqual(['instance.pem']);
        expect(Fs.readFileSync(keyPath, 'utf8')).toMatch(/^-----BEGIN PRIVATE KEY-----/);
    });

    it('signs with the key the record names', async () => {
        const made = await identity.ensureForClaim();
        const signer = await identity.signer();
        expect(signer.instanceId).toBe(made.instanceId);
        expect(signer.kid).toBe(made.kid);
        expect(cloudPublicJwkOf(signer.privateKey)).toEqual(made.publicJwk);
    });

    it('answers the identity it has on a later claim', async () => {
        const first = await identity.ensureForClaim();
        expect(await identity.ensureForClaim()).toEqual(first);
    });

    it('reads key-missing without the file, and makes a new key under the same instance id', async () => {
        const first = await identity.ensureForClaim();
        Fs.rmSync(keyPath);
        expect(await identity.state()).toBe('key-missing');
        await expect(identity.signer()).rejects.toMatchObject({ state: 'key-missing' });

        const second = await identity.ensureForClaim();
        expect(second.instanceId).toBe(first.instanceId);
        expect(second.kid).not.toBe(first.kid);
        expect(await identity.state()).toBe('ready');
    });

    it('reads key-mismatch for another key or no key at all in the file, and refuses to claim over it', async () => {
        await identity.ensureForClaim();
        const other = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
        Fs.writeFileSync(keyPath, other, { mode: 0o600 });
        expect(await identity.state()).toBe('key-mismatch');
        await expect(identity.ensureForClaim()).rejects.toBeInstanceOf(CloudIdentityError);
        await expect(identity.signer()).rejects.toMatchObject({ state: 'key-mismatch' });
        expect(Fs.readFileSync(keyPath, 'utf8')).toBe(other);

        Fs.writeFileSync(keyPath, 'not a key', { mode: 0o600 });
        expect(await identity.state()).toBe('key-mismatch');
        const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
        Fs.writeFileSync(keyPath, rsa, { mode: 0o600 });
        expect(await identity.state()).toBe('key-mismatch');
    });

    it('tightens a key file readable by others and says so', async () => {
        await identity.ensureForClaim();
        Fs.chmodSync(keyPath, 0o644);
        expect(await identity.state()).toBe('ready');
        expect(modeOf(keyPath)).toBe(0o600);
        expect(warnings).toEqual([expect.stringContaining('was readable by others (mode 644)')]);
    });

    it('replaces a key file no record names on the first claim', async () => {
        Fs.mkdirSync(Path.dirname(keyPath), { recursive: true });
        Fs.writeFileSync(keyPath, 'left over', { mode: 0o600 });
        const made = await identity.ensureForClaim();
        expect(await identity.state()).toBe('ready');
        expect((await identity.signer()).kid).toBe(made.kid);
    });

    it('writes the record before the key, so a failed write reads key-missing and the next claim repairs it', async () => {
        Fs.mkdirSync(root, { recursive: true });
        Fs.writeFileSync(Path.join(root, 'keys'), 'a file where the key folder belongs');
        await expect(identity.ensureForClaim()).rejects.toThrow();
        expect(await identity.state()).toBe('key-missing');
        const recorded = (await identity.publicIdentity())?.instanceId;

        Fs.rmSync(Path.join(root, 'keys'));
        expect((await identity.ensureForClaim()).instanceId).toBe(recorded);
        expect(await identity.state()).toBe('ready');
    });

    it('fingerprints the database and the host with stable markers', async () => {
        const fingerprint = await identity.fingerprint();
        expect(fingerprint.db).toMatch(/^[0-9a-f]{64}$/);
        expect(fingerprint.host).toMatch(/^[0-9a-f]{64}$/);

        const marker = Path.join(Path.dirname(keyPath), HOST_MARKER_FILE);
        expect(modeOf(marker)).toBe(0o600);
        const reloaded = new CloudIdentityService({ store, keyPath });
        expect(await reloaded.fingerprint()).toEqual(fingerprint);
    });

    it('tells another key folder by its host digest and another database by its db digest', async () => {
        const fingerprint = await identity.fingerprint();
        const elsewhere = new CloudIdentityService({ store, keyPath: Path.join(root, 'elsewhere', 'instance.pem') });
        const moved = await elsewhere.fingerprint();
        expect(moved.db).toBe(fingerprint.db);
        expect(moved.host).not.toBe(fingerprint.host);

        await Mongoose.connection.collection('_herp_cloud').deleteMany({});
        expect((await identity.fingerprint()).db).not.toBe(fingerprint.db);
    });
});
