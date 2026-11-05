import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import * as Fs from 'node:fs';
import type Mongoose from 'mongoose';
import type { SecretKeyringState } from 'herp-types';
import { createKeyring, readKeyring } from './SecretKeyring.js';
import type { ISecretKeyringFile, KeyringRead } from './SecretKeyring.js';
import { SecretStoreError, assertSecretAddress, joinSecretPath } from './ISecretStore.js';
import type { ISecretAddress, ISecretRecoveryInfo, ISecretStore, SecretStatuses } from './ISecretStore.js';

/**
 * @file The local secret store: every secret is one AES-256-GCM encrypted row in `_herp_secrets`,
 * its key is in the keyring file at `secrets.keyPath`. The database also notes which keys exist
 * (`_herp_secrets_keyring`), so a lost or swapped keyring file shows as such and is never silently
 * replaced by a new one.
 */

/** One row per secret. The value is never stored in plain text. */
export const SECRET_COLLECTION = '_herp_secrets';
/** One document naming the keys the rows may use. */
export const SECRET_KEYRING_COLLECTION = '_herp_secrets_keyring';

const KEYRING_DOCUMENT_ID = 'keyring';
const DUPLICATE_KEY = 11000;

export interface ISecretRow {
    owner: string;
    path: string;
    kid: string;
    iv: string;
    ct: string;
    tag: string;
    /** Counts the writes of this secret; part of the additional data, so an old row cannot come back. */
    v: number;
    createdAt: Date;
    createdBy: string;
    updatedAt: Date;
    updatedBy: string;
    lastRevealedAt?: Date;
    lastRevealedBy?: string;
}

interface IKeyringRecord {
    _id: string;
    kids: Array<string>;
    createdAt: Date;
    /** Set when an administrator confirmed the recovery kit; removed whenever a key is added. */
    recoveryConfirmedAt?: Date;
    recoveryConfirmedBy?: string;
}

export interface ILocalSecretStoreOptions {
    db: () => Mongoose.mongo.Db;
    /** The keyring file, undefined when not configured. Read anew on every use. */
    keyPath: () => string | undefined;
    /** Where keyring events and a too wide file mode are reported. */
    log: (message: string, variant: 'info' | 'warning') => void;
}

/**
 * The additional authenticated data: a row copied to another owner or path, or an older version
 * of the same row, does not decrypt.
 */
function additionalData(owner: string, path: string, kid: string, v: number): Buffer {
    return Buffer.from(`${owner}|${path}|${kid}|${v}`, 'utf8');
}

class LocalSecretStore implements ISecretStore {
    private readonly _options: ILocalSecretStoreOptions;
    /** The last keyring read, kept while the file is unchanged: the api key check reads it on every request. */
    private _cache?: { keyPath: string; stamp: string; read: KeyringRead };

    constructor(options: ILocalSecretStoreOptions) {
        this._options = options;
    }

    private _rows(): Mongoose.mongo.Collection<ISecretRow> {
        return this._options.db().collection<ISecretRow>(SECRET_COLLECTION);
    }

    private _keyringRecords(): Mongoose.mongo.Collection<IKeyringRecord> {
        return this._options.db().collection<IKeyringRecord>(SECRET_KEYRING_COLLECTION);
    }

    /** Creates the index on (owner, path). Called once at boot. */
    public async init(): Promise<void> {
        await this._rows().createIndex({ owner: 1, path: 1 }, { unique: true, name: 'herp_owner_path' });
    }

    public async state(): Promise<SecretKeyringState> {
        const keyPath = this._options.keyPath();
        if (!keyPath) {
            return 'unconfigured';
        }
        return this._stateOf(await this._keyringRecord(), this._read(keyPath));
    }

    public async set(address: ISecretAddress, value: string, actor: string): Promise<void> {
        assertSecretAddress(address);
        if (typeof value !== 'string') {
            throw new SecretStoreError('invalid-address', `A secret of ${address.owner} must be a text.`);
        }
        const keyring = await this._ensureForWrite();
        const owner = address.owner;
        const path = joinSecretPath(address.path);
        // Optimistic: the write counts on the version it read. A concurrent write makes the filter
        // miss (or the insert collide), and this one tries again with the newer version.
        for (let attempt = 0; attempt < 3; attempt++) {
            const current = await this._rows().findOne({ owner, path }, { projection: { v: 1 } });
            const v = (current?.v ?? 0) + 1;
            const iv = randomBytes(12);
            const cipher = createCipheriv('aes-256-gcm', keyring.active.key, iv);
            cipher.setAAD(additionalData(owner, path, keyring.active.kid, v));
            const ct = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
            const now = new Date();
            try {
                const result = await this._rows().updateOne(
                    current ? { owner, path, v: current.v } : { owner, path, v: { $exists: false } },
                    {
                        $set: {
                            kid: keyring.active.kid,
                            iv: iv.toString('base64'),
                            ct: ct.toString('base64'),
                            tag: cipher.getAuthTag().toString('base64'),
                            v,
                            updatedAt: now,
                            updatedBy: actor,
                        },
                        $setOnInsert: { createdAt: now, createdBy: actor },
                    },
                    { upsert: !current },
                );
                if (result.matchedCount === 1 || result.upsertedCount === 1) {
                    return;
                }
            } catch (error) {
                if ((error as { code?: number }).code !== DUPLICATE_KEY) {
                    throw error;
                }
            }
        }
        throw new Error(`The secret ${path} of ${owner} was written by others at the same time; try again.`);
    }

    public async clear(address: ISecretAddress): Promise<void> {
        assertSecretAddress(address);
        await this._rows().deleteOne({ owner: address.owner, path: joinSecretPath(address.path) });
    }

    public async clearOwner(owner: string): Promise<number> {
        assertSecretAddress({ owner, path: ['_'] });
        return (await this._rows().deleteMany({ owner })).deletedCount;
    }

    public async reveal(address: ISecretAddress, revealedTo?: string): Promise<string | undefined> {
        assertSecretAddress(address);
        const owner = address.owner;
        const path = joinSecretPath(address.path);
        const row = await this._rows().findOne({ owner, path });
        if (!row) {
            return undefined;
        }
        const unreadable = new SecretStoreError('unreadable', `The secret ${path} of ${owner} cannot be read: its key is not in a readable keyring.`);
        const key = this._fileKeyring()?.keys.get(row.kid);
        if (!key) {
            throw unreadable;
        }
        let value: string;
        try {
            const decipher = createDecipheriv('aes-256-gcm', key.key, Buffer.from(row.iv, 'base64'));
            decipher.setAAD(additionalData(owner, path, row.kid, row.v));
            decipher.setAuthTag(Buffer.from(row.tag, 'base64'));
            value = Buffer.concat([decipher.update(Buffer.from(row.ct, 'base64')), decipher.final()]).toString('utf8');
        } catch {
            throw unreadable;
        }
        if (revealedTo) {
            await this._rows().updateOne({ owner, path, v: row.v }, { $set: { lastRevealedAt: new Date(), lastRevealedBy: revealedTo } });
        }
        return value;
    }

    public async statuses(owners: ReadonlyArray<string>): Promise<SecretStatuses> {
        const statuses: SecretStatuses = new Map();
        if (owners.length === 0) {
            return statuses;
        }
        const rows = await this._rows().find({ owner: { $in: [...owners] } }, { projection: { owner: 1, path: 1, kid: 1 } }).toArray();
        if (rows.length === 0) {
            return statuses;
        }
        const keyring = this._fileKeyring();
        for (const row of rows) {
            const forOwner = statuses.get(row.owner) ?? new Map();
            forOwner.set(row.path, keyring?.keys.has(row.kid) ? 'set' : 'unreadable');
            statuses.set(row.owner, forOwner);
        }
        return statuses;
    }

    public async recoveryInfo(): Promise<ISecretRecoveryInfo> {
        const record = await this._keyringRecord();
        return {
            keyringCreatedAt: record?.createdAt,
            recoveryConfirmedAt: record?.recoveryConfirmedAt,
            recoveryConfirmedBy: record?.recoveryConfirmedBy,
        };
    }

    /** The keyring file as it is: put back at `secrets.keyPath`, it restores every key. */
    public async recoveryKit(): Promise<string> {
        const keyPath = this._options.keyPath();
        if (!keyPath || !(await this._readyKeyring())) {
            throw new SecretStoreError((await this.state()), 'There is no usable keyring to take a recovery kit from.');
        }
        return Fs.readFileSync(keyPath, 'utf8');
    }

    public async confirmRecovery(actor: string): Promise<void> {
        const result = await this._keyringRecords().updateOne(
            { _id: KEYRING_DOCUMENT_ID },
            { $set: { recoveryConfirmedAt: new Date(), recoveryConfirmedBy: actor } },
        );
        if (result.matchedCount === 0) {
            throw new SecretStoreError('none', 'There is no keyring yet whose recovery kit could be confirmed.');
        }
    }

    private async _keyringRecord(): Promise<IKeyringRecord | null> {
        return this._keyringRecords().findOne({ _id: KEYRING_DOCUMENT_ID });
    }

    /**
     * Reads the keyring file, or answers the last read while the file is unchanged. The mode is
     * part of the stamp, so a widened mode is seen and tightened at once.
     */
    private _read(keyPath: string): KeyringRead {
        let stamp: string | undefined;
        try {
            const stat = Fs.statSync(keyPath);
            stamp = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.mode}`;
        } catch {
            stamp = undefined;
        }
        if (stamp && this._cache?.keyPath === keyPath && this._cache.stamp === stamp) {
            return this._cache.read;
        }
        const read = readKeyring(keyPath, (message) => this._options.log(message, 'warning'));
        this._cache = stamp && 'keyring' in read ? { keyPath, stamp, read } : undefined;
        return read;
    }

    /**
     * The keys of the keyring file, whatever the database records: a row's kid is a digest of its
     * key, so a key found under that kid is the one the row was written with. Reads need no more.
     */
    private _fileKeyring(): ISecretKeyringFile | undefined {
        const keyPath = this._options.keyPath();
        if (!keyPath) {
            return undefined;
        }
        const read = this._read(keyPath);
        return 'keyring' in read ? read.keyring : undefined;
    }

    /**
     * - no record, no file: `none`;
     * - no record, a valid file: `ready`, the file is taken over at the next write (a database
     *   reset or a failed record write after the file was made);
     * - a record and a file with every recorded key: `ready`;
     * - a record and no readable file: `key-missing`;
     * - otherwise `key-mismatch`.
     */
    private _stateOf(record: IKeyringRecord | null, read: KeyringRead): SecretKeyringState {
        if ('failure' in read) {
            if (read.failure === 'foreign') {
                return 'key-mismatch';
            }
            return record ? 'key-missing' : 'none';
        }
        if (!record) {
            return 'ready';
        }
        return record.kids.every((kid) => read.keyring.keys.has(kid)) ? 'ready' : 'key-mismatch';
    }

    /** The keyring when the state is `ready`, else undefined. */
    private async _readyKeyring(): Promise<ISecretKeyringFile | undefined> {
        const keyPath = this._options.keyPath();
        if (!keyPath) {
            return undefined;
        }
        const read = this._read(keyPath);
        if (!('keyring' in read)) {
            return undefined;
        }
        return this._stateOf(await this._keyringRecord(), read) === 'ready' ? read.keyring : undefined;
    }

    /**
     * The keyring to write with. It is created when there is none, and only then: a recorded
     * keyring whose file is gone is refused while any row still uses one of its keys, because a new
     * key would leave those rows unreadable for good. Without such rows it is made anew. The file is
     * written before the record, so a failed record write leaves a file the next write takes over.
     */
    private async _ensureForWrite(): Promise<ISecretKeyringFile> {
        const keyPath = this._options.keyPath();
        if (!keyPath) {
            throw new SecretStoreError('unconfigured', 'No secret can be stored: secrets.keyPath is not configured. Set it to a file on its own backed-up volume.');
        }
        const record = await this._keyringRecord();
        const read = this._read(keyPath);
        let state = this._stateOf(record, read);
        // A recorded keyring nobody uses any more may be replaced, and then its record as well.
        let replaceRecord = false;
        if (state === 'key-missing' && record && !(await this._rows().findOne({ kid: { $in: record.kids } }, { projection: { _id: 1 } }))) {
            state = 'none';
            replaceRecord = true;
        }
        if (state === 'key-mismatch') {
            throw new SecretStoreError('key-mismatch', `No secret can be stored: the keyring ${keyPath} holds other keys than this database names. Restore the right keyring file.`);
        }
        if (state === 'key-missing') {
            throw new SecretStoreError('key-missing', `No secret can be stored: the keyring ${keyPath} cannot be read. Restore it from its backup or the recovery kit.`);
        }
        let keyring: ISecretKeyringFile;
        if ('keyring' in read) {
            keyring = read.keyring;
        } else {
            try {
                keyring = createKeyring(keyPath, (message) => this._options.log(message, 'warning'));
            } catch (error) {
                throw new SecretStoreError('none', `No secret can be stored: the keyring ${keyPath} could not be written (${(error as Error).message}).`);
            }
            this._options.log(`A new secret keyring was created at ${keyPath} (key ${keyring.active.kid}). Back it up apart from the database and keep the recovery kit.`, 'info');
        }
        if (replaceRecord) {
            await this._keyringRecords().updateOne(
                { _id: KEYRING_DOCUMENT_ID },
                { $set: { kids: [...keyring.keys.keys()], createdAt: new Date() }, $unset: { recoveryConfirmedAt: '', recoveryConfirmedBy: '' } },
                { upsert: true },
            );
        } else if (!record || !record.kids.includes(keyring.active.kid)) {
            await this._keyringRecords().updateOne(
                { _id: KEYRING_DOCUMENT_ID },
                // A key the kit does not hold makes the kit incomplete: it has to be confirmed again.
                { $addToSet: { kids: { $each: [...keyring.keys.keys()] } }, $setOnInsert: { createdAt: new Date() }, $unset: { recoveryConfirmedAt: '', recoveryConfirmedBy: '' } },
                { upsert: true },
            );
        }
        return keyring;
    }
}

export default LocalSecretStore;
