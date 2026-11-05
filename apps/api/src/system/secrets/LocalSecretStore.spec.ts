import * as Fs from 'node:fs';
import * as Os from 'node:os';
import * as Path from 'node:path';
import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import LocalSecretStore, { SECRET_COLLECTION, SECRET_KEYRING_COLLECTION } from './LocalSecretStore.js';
import type { ISecretRow } from './LocalSecretStore.js';
import { createKeyring } from './SecretKeyring.js';
import { SecretStoreError } from './ISecretStore.js';
import type { ISecretAddress } from './ISecretStore.js';

/**
 * @file Tests for the local secret store: the keyring states, encryption with bound additional
 * data, the refusal to replace a keyring that rows still need, and the status lookup.
 */

/** The permission bits of a file's mode (its low nine), without the bitwise operators the linter forbids. */
const modeOf = (path: string): number => Fs.statSync(path).mode % 0o1000;

const OWNER = 'Content__email__mailboxes.6aeb2bbbf5bf3dd31e3f7fe2';
const OTHER_OWNER = 'Content__email__mailboxes.6aeb2bbbf5bf3dd31e3f7fe3';
const ADDRESS: ISecretAddress = { owner: OWNER, path: ['password'] };

describe('LocalSecretStore', () => {
    let mongoServer: MongoMemoryServer;
    let root: string;
    let keyPath: string | undefined;
    let logged: Array<{ message: string, variant: string }>;
    let store: LocalSecretStore;

    const rows = () => Mongoose.connection.db!.collection<ISecretRow>(SECRET_COLLECTION);

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
    });

    beforeEach(async () => {
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'herp-secrets-'));
        keyPath = Path.join(root, 'secrets', 'keyring.json');
        logged = [];
        store = new LocalSecretStore({
            db: () => Mongoose.connection.db!,
            keyPath: () => keyPath,
            log: (message, variant) => logged.push({ message, variant }),
        });
        await store.init();
    });

    afterEach(async () => {
        Fs.rmSync(root, { recursive: true, force: true });
        await Mongoose.connection.collection(SECRET_COLLECTION).deleteMany({});
        await Mongoose.connection.collection(SECRET_KEYRING_COLLECTION).deleteMany({});
    });

    afterAll(async () => {
        await Mongoose.disconnect();
        await mongoServer.stop();
    });

    it('refuses every write while secrets.keyPath is not configured', async () => {
        keyPath = undefined;
        expect(await store.state()).toBe('unconfigured');
        await expect(store.set(ADDRESS, 'hunter2', 'test')).rejects.toMatchObject({ reason: 'unconfigured' });
    });

    it('makes no keyring before the first secret is written', async () => {
        expect(await store.state()).toBe('none');
        expect(Fs.existsSync(Path.dirname(keyPath!))).toBe(false);
        expect(await store.reveal(ADDRESS)).toBeUndefined();
    });

    it('creates a 0600 keyring in a 0700 folder with the first secret and reads the value back', async () => {
        await store.set(ADDRESS, 'hunter2', 'Content__system__users.6aeb2bbbf5bf3dd31e3f7fd8');

        expect(await store.state()).toBe('ready');
        expect(modeOf(keyPath!)).toBe(0o600);
        expect(modeOf(Path.dirname(keyPath!))).toBe(0o700);
        expect(Fs.readdirSync(Path.dirname(keyPath!))).toEqual(['keyring.json']);
        expect(logged).toEqual([expect.objectContaining({ variant: 'info', message: expect.stringContaining('A new secret keyring was created') })]);
        expect(await store.reveal(ADDRESS)).toBe('hunter2');
    });

    it('never stores the value in plain text and counts the writes', async () => {
        await store.set(ADDRESS, 'hunter2', 'test');
        const first = await rows().findOne({ owner: OWNER });
        await store.set(ADDRESS, 'hunter2', 'test');
        const second = await rows().findOne({ owner: OWNER });

        expect(JSON.stringify(second)).not.toContain('hunter2');
        expect(first!.v).toBe(1);
        expect(second!.v).toBe(2);
        expect(second!.ct).not.toBe(first!.ct);
        expect(second!.iv).not.toBe(first!.iv);
        expect(second!.createdBy).toBe('test');
    });

    it('does not decrypt a row copied to another owner or an older version put back', async () => {
        await store.set(ADDRESS, 'first', 'test');
        const old = await rows().findOne({ owner: OWNER });
        await store.set(ADDRESS, 'second', 'test');

        const { _id, ...copy } = old!;
        await rows().insertOne({ ...copy, owner: OTHER_OWNER } as ISecretRow);
        await expect(store.reveal({ owner: OTHER_OWNER, path: ['password'] })).rejects.toMatchObject({ reason: 'unreadable' });

        await rows().updateOne({ owner: OWNER }, { $set: { ct: old!.ct, iv: old!.iv, tag: old!.tag } });
        await expect(store.reveal(ADDRESS)).rejects.toBeInstanceOf(SecretStoreError);
    });

    it('notes on the row to whom a value was revealed', async () => {
        await store.set(ADDRESS, 'hunter2', 'test');
        await store.reveal(ADDRESS);
        expect((await rows().findOne({ owner: OWNER }))!.lastRevealedBy).toBeUndefined();

        await store.reveal(ADDRESS, 'App.6aeb2bbbf5bf3dd31e3f7fe9');
        expect((await rows().findOne({ owner: OWNER }))!.lastRevealedBy).toBe('App.6aeb2bbbf5bf3dd31e3f7fe9');
    });

    it('reports a lost keyring and refuses to replace it while rows still need its key', async () => {
        await store.set(ADDRESS, 'hunter2', 'test');
        Fs.rmSync(keyPath!);

        expect(await store.state()).toBe('key-missing');
        await expect(store.set(ADDRESS, 'new', 'test')).rejects.toMatchObject({ reason: 'key-missing' });
        await expect(store.reveal(ADDRESS)).rejects.toMatchObject({ reason: 'unreadable' });
        expect(await store.statuses([OWNER])).toEqual(new Map([[OWNER, new Map([['password', 'unreadable']])]]));
        expect(Fs.existsSync(keyPath!)).toBe(false);
    });

    it('makes a new keyring for a lost one that no row uses any more', async () => {
        await store.set(ADDRESS, 'hunter2', 'test');
        await store.clear(ADDRESS);
        Fs.rmSync(keyPath!);

        await store.set(ADDRESS, 'again', 'test');
        expect(await store.state()).toBe('ready');
        expect(await store.reveal(ADDRESS)).toBe('again');
    });

    it('refuses a keyring file with other keys than the database names', async () => {
        await store.set(ADDRESS, 'hunter2', 'test');
        Fs.rmSync(keyPath!);
        createKeyring(keyPath!, () => undefined);

        expect(await store.state()).toBe('key-mismatch');
        await expect(store.set(ADDRESS, 'new', 'test')).rejects.toMatchObject({ reason: 'key-mismatch' });
    });

    it('takes over a valid keyring file the database does not know yet', async () => {
        const made = createKeyring(keyPath!, () => undefined);
        expect(await store.state()).toBe('ready');

        await store.set(ADDRESS, 'hunter2', 'test');
        expect(JSON.parse(Fs.readFileSync(keyPath!, 'utf8')).active).toBe(made.active.kid);
        expect((await rows().findOne({ owner: OWNER }))!.kid).toBe(made.active.kid);
        expect(logged).toEqual([]);
    });

    it('takes a file that is no keyring for a mismatch and never overwrites it', async () => {
        Fs.mkdirSync(Path.dirname(keyPath!), { recursive: true });
        Fs.writeFileSync(keyPath!, '{"something": "else"}', { mode: 0o600 });

        expect(await store.state()).toBe('key-mismatch');
        await expect(store.set(ADDRESS, 'hunter2', 'test')).rejects.toMatchObject({ reason: 'key-mismatch' });
        expect(Fs.readFileSync(keyPath!, 'utf8')).toBe('{"something": "else"}');
    });

    it('tightens a keyring readable by others and reports it', async () => {
        await store.set(ADDRESS, 'hunter2', 'test');
        Fs.chmodSync(keyPath!, 0o644);

        expect(await store.reveal(ADDRESS)).toBe('hunter2');
        expect(modeOf(keyPath!)).toBe(0o600);
        expect(logged).toContainEqual(expect.objectContaining({ variant: 'warning', message: expect.stringContaining('readable by others') }));
    });

    it('answers the statuses of several owners in one go and clears them', async () => {
        await store.set(ADDRESS, 'a', 'test');
        await store.set({ owner: OWNER, path: ['accounts', 'Item.6aeb2bbbf5bf3dd31e3f7fe4', 'password'] }, 'b', 'test');
        await store.set({ owner: OTHER_OWNER, path: ['password'] }, 'c', 'test');

        expect(await store.statuses([OWNER, OTHER_OWNER, 'Content__x__y.6aeb2bbbf5bf3dd31e3f7fe5'])).toEqual(new Map([
            [OWNER, new Map([['password', 'set'], ['accounts/Item.6aeb2bbbf5bf3dd31e3f7fe4/password', 'set']])],
            [OTHER_OWNER, new Map([['password', 'set']])],
        ]));

        await store.clear(ADDRESS);
        expect(await store.reveal(ADDRESS)).toBeUndefined();
        expect(await store.clearOwner(OWNER)).toBe(1);
        expect(await store.statuses([OWNER])).toEqual(new Map());
    });

    it('refuses addresses that are no hid and path', async () => {
        await expect(store.set({ owner: 'nohid', path: ['password'] }, 'x', 'test')).rejects.toMatchObject({ reason: 'invalid-address' });
        await expect(store.set({ owner: OWNER, path: [] }, 'x', 'test')).rejects.toMatchObject({ reason: 'invalid-address' });
        await expect(store.set({ owner: OWNER, path: ['a/b'] }, 'x', 'test')).rejects.toMatchObject({ reason: 'invalid-address' });
    });

    it('keeps one row per secret when two writes race', async () => {
        await Promise.all([store.set(ADDRESS, 'one', 'test'), store.set(ADDRESS, 'two', 'test')]);
        expect(await rows().countDocuments({ owner: OWNER })).toBe(1);
        expect(['one', 'two']).toContain(await store.reveal(ADDRESS));
    });

    it('hands out the keyring file as recovery kit, which restores the keys when put back', async () => {
        await expect(store.recoveryKit()).rejects.toBeInstanceOf(SecretStoreError);
        await store.set(ADDRESS, 'hunter2', 'test');

        const kit = await store.recoveryKit();
        Fs.rmSync(keyPath!);
        expect(await store.state()).toBe('key-missing');
        Fs.writeFileSync(keyPath!, kit, { mode: 0o600 });
        expect(await store.state()).toBe('ready');
        expect(await store.reveal(ADDRESS)).toBe('hunter2');
    });

    it('notes the confirmation of the kit, and drops it when a new key comes', async () => {
        await expect(store.confirmRecovery('admin')).rejects.toMatchObject({ reason: 'none' });
        await store.set(ADDRESS, 'hunter2', 'test');
        await store.confirmRecovery('admin');
        expect(await store.recoveryInfo()).toMatchObject({ recoveryConfirmedBy: 'admin', recoveryConfirmedAt: expect.any(Date), keyringCreatedAt: expect.any(Date) });

        await store.clear(ADDRESS);
        Fs.rmSync(keyPath!);
        await store.set(ADDRESS, 'again', 'test');
        expect((await store.recoveryInfo()).recoveryConfirmedAt).toBeUndefined();
    });
});
