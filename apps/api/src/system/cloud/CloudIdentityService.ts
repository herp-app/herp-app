import { createPrivateKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import * as Fs from 'node:fs';
import * as Path from 'node:path';
import type { CloudConnectIdentityState } from 'herp-core';
import { isCloudInstanceId } from 'herp-core/cloud';
import type { CloudInstanceId, CloudPublicJwk, ICloudFingerprint } from 'herp-core/cloud';
import { getCloudConfig } from '../../serverconfig/index.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import CloudStateStore from './CloudStateStore.js';
import type { ICloudIdentityRecord } from './CloudStateStore.js';
import { cloudJwkThumbprint, cloudPublicJwkOf, sha256Hex } from './cloudKeys.js';
import type { ICloudInstanceSigner } from './cloudTokens.js';

/**
 * @file The instance's identity towards herp Cloud: the instance id, the private key file and the
 * host marker beside it.
 */

/** The host marker's file name, beside the key file. */
export const HOST_MARKER_FILE = 'host-marker';

/** Why the identity cannot be used, for the caller to turn into a refusal. */
export class CloudIdentityError extends Error {
    readonly state: Exclude<CloudConnectIdentityState, 'ready'>;

    constructor(state: Exclude<CloudConnectIdentityState, 'ready'>, message: string) {
        super(message);
        this.name = 'CloudIdentityError';
        this.state = state;
    }
}

/** The public identity, as the claim and the status show it. */
export interface ICloudPublicIdentity {
    instanceId: CloudInstanceId;
    publicJwk: CloudPublicJwk;
    kid: string;
}

export interface ICloudIdentityServiceOptions {
    store: CloudStateStore;
    /** The key file; read from `cloud.keyPath` on every use when not given. */
    keyPath?: string;
    /** Where a key file with a too wide mode is reported; the system log when not given. */
    warn?: (message: string) => void;
}

/** The key file's content, or why there is none to use. */
type KeyRead = { key: KeyObject } | { failure: 'missing' | 'unreadable' | 'foreign' };

/**
 * The instance's identity towards herp Cloud: its id, its key pair and its fingerprint.
 *
 * The id is a herp hid of type `Instance`, minted once at runtime and kept for good. The private key
 * is a P-256 key in a PKCS#8 PEM at `cloud.keyPath`, outside the backed-up data, mode 0600 in a
 * 0700 folder; the database keeps only its public half and thumbprint. Nothing is made at boot: the
 * key and the id come into being on the first claim, so an unpaired core has no identity at all.
 *
 * The key file is read whenever the key is needed and checked against the record each time, so a
 * replaced or removed file shows at once instead of after a restart. The private key never leaves
 * the process.
 */
class CloudIdentityService {
    private static instance: CloudIdentityService;

    private readonly _store: CloudStateStore;
    private readonly _keyPath?: string;
    private readonly _warn: (message: string) => void;

    public static getInstance(): CloudIdentityService {
        if (!CloudIdentityService.instance) {
            CloudIdentityService.instance = new CloudIdentityService({ store: CloudStateStore.getInstance() });
        }
        return CloudIdentityService.instance;
    }

    constructor(options: ICloudIdentityServiceOptions) {
        this._store = options.store;
        this._keyPath = options.keyPath;
        this._warn = options.warn ?? ((message) => {
            SystemLogMessageService.getInstance().log({ message, variant: 'warning', source: 'server', category: 'administration' });
        });
    }

    /** The key file in use. */
    public get keyPath(): string {
        return this._keyPath ?? getCloudConfig().keyPath;
    }

    /**
     * The identity's state:
     * - `none`: no record, never claimed;
     * - `ready`: the key file holds the key the record names;
     * - `key-missing`: there is a record but the file cannot be read;
     * - `key-mismatch`: the file holds something else than the recorded key.
     */
    public async state(): Promise<CloudConnectIdentityState> {
        const identity = (await this._store.load()).identity;
        if (!identity) {
            return 'none';
        }
        return this._stateOf(identity, this._readKey());
    }

    /** The public identity, when there is a record; the key file is not consulted. */
    public async publicIdentity(): Promise<ICloudPublicIdentity | undefined> {
        const identity = (await this._store.load()).identity;
        return identity ? { instanceId: identity.instanceId, publicJwk: identity.publicJwk, kid: identity.kid } : undefined;
    }

    /**
     * Makes sure there is an identity to claim with and answers it:
     * - `none`: a new key and a new instance id;
     * - `key-missing`: a new key under the kept instance id, the recovery after a lost key (the
     *   operator disconnected the instance in herp Cloud first; the cloud then takes the new key and
     *   keeps the slug);
     * - `key-mismatch`: refused, because the file may be a key the operator still needs;
     * - `ready`: the identity as it is.
     *
     * The record is written before the file: should the file then fail to be written, the identity
     * reads `key-missing` and the next claim repairs it. The other order would leave a key no record
     * names, `key-mismatch`, which only the operator can resolve. A key file without any record
     * speaks for no instance the core still knows, and is replaced.
     */
    public async ensureForClaim(): Promise<ICloudPublicIdentity> {
        const current = (await this._store.load()).identity;
        if (current) {
            const state = this._stateOf(current, this._readKey());
            if (state === 'ready') {
                return { instanceId: current.instanceId, publicJwk: current.publicJwk, kid: current.kid };
            }
            if (state === 'key-mismatch') {
                throw new CloudIdentityError('key-mismatch', `The key file ${this.keyPath} holds another key than this instance's; move it aside or restore the right one before pairing.`);
            }
        }

        const instanceId = current?.instanceId ?? new HerpId('Instance').toString();
        if (!isCloudInstanceId(instanceId)) {
            throw new Error(`${instanceId} is no instance id.`);
        }
        const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
        const publicJwk = cloudPublicJwkOf(privateKey);
        const record: ICloudIdentityRecord = {
            instanceId,
            publicJwk,
            kid: cloudJwkThumbprint(publicJwk),
            createdAt: new Date().toISOString(),
        };
        await this._store.update({ identity: record });
        this._writeKey(privateKey);
        return { instanceId: record.instanceId, publicJwk: record.publicJwk, kid: record.kid };
    }

    /**
     * What signs instance tokens: the id, the thumbprint and the private key. Throws a
     * `CloudIdentityError` unless the identity is `ready`.
     */
    public async signer(): Promise<ICloudInstanceSigner> {
        const identity = (await this._store.load()).identity;
        if (!identity) {
            throw new CloudIdentityError('none', 'This instance has no cloud identity yet; it is made by the first pairing.');
        }
        const read = this._readKey();
        const state = this._stateOf(identity, read);
        if (state !== 'ready' || !('key' in read)) {
            throw state === 'key-mismatch'
                ? new CloudIdentityError('key-mismatch', `The key file ${this.keyPath} holds another key than this instance's.`)
                : new CloudIdentityError('key-missing', `The key file ${this.keyPath} cannot be read.`);
        }
        return { instanceId: identity.instanceId, kid: identity.kid, privateKey: read.key };
    }

    /**
     * The fingerprint every token carries: digests of a random marker in the database and of a
     * random marker beside the key. A copy of the database on another host, or a second process
     * with its own key folder, shows another fingerprint; the cloud records such a clone in its
     * audit. Both markers are made on first use and never change.
     */
    public async fingerprint(): Promise<ICloudFingerprint> {
        const dbMarker = await this._store.ensureDbMarker();
        return {
            db: sha256Hex(`herp-cloud-db:${dbMarker}`),
            host: sha256Hex(`herp-cloud-host:${this._ensureHostMarker()}`),
        };
    }

    private _stateOf(identity: ICloudIdentityRecord, read: KeyRead): CloudConnectIdentityState {
        if ('failure' in read) {
            return read.failure === 'foreign' ? 'key-mismatch' : 'key-missing';
        }
        let kid: string;
        try {
            kid = cloudJwkThumbprint(cloudPublicJwkOf(read.key));
        } catch {
            return 'key-mismatch';
        }
        return kid === identity.kid ? 'ready' : 'key-mismatch';
    }

    /**
     * Reads the key file. A file that cannot be read counts as missing; one that holds no private
     * EC key at all as foreign. A mode wider than 0600 is tightened and reported, never ignored:
     * someone else on the host may have read the key.
     */
    private _readKey(): KeyRead {
        const keyPath = this.keyPath;
        let pem: string;
        try {
            this._tightenMode(keyPath);
            pem = Fs.readFileSync(keyPath, 'utf8');
        } catch (error) {
            return { failure: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' };
        }
        try {
            const key = createPrivateKey(pem);
            if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
                return { failure: 'foreign' };
            }
            return { key };
        } catch {
            return { failure: 'foreign' };
        }
    }

    private _tightenMode(file: string): void {
        // The permission bits are the low nine of the mode, those of group and others its low six;
        // read arithmetically, since the linter forbids bitwise operators.
        const mode = Fs.statSync(file).mode % 0o1000;
        if (mode % 0o100 !== 0) {
            Fs.chmodSync(file, 0o600);
            this._warn(`The cloud instance key ${file} was readable by others (mode ${mode.toString(8)}); it is now 0600. If others on this host may have read it, disconnect the instance and pair it again with a new key.`);
        }
    }

    /**
     * Writes the key atomically: a 0600 temp file in the 0700 key folder, renamed over the old file,
     * so a crash never leaves half a key and the key is never readable by others, not even briefly.
     */
    private _writeKey(privateKey: KeyObject): void {
        const keyPath = this.keyPath;
        Fs.mkdirSync(Path.dirname(keyPath), { recursive: true, mode: 0o700 });
        const temp = `${keyPath}.${randomBytes(6).toString('hex')}.tmp`;
        const pem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
        try {
            Fs.writeFileSync(temp, pem, { mode: 0o600, flag: 'wx' });
            Fs.renameSync(temp, keyPath);
        } catch (error) {
            Fs.rmSync(temp, { force: true });
            throw error;
        }
    }

    /**
     * The host marker beside the key file: 32 random bytes in hex, created exclusively with mode
     * 0600, so two processes racing for it agree on the one that was written first.
     */
    private _ensureHostMarker(): string {
        const file = Path.join(Path.dirname(this.keyPath), HOST_MARKER_FILE);
        const read = (): string | undefined => {
            try {
                const marker = Fs.readFileSync(file, 'utf8').trim();
                return marker.length >= 32 ? marker : undefined;
            } catch {
                return undefined;
            }
        };
        const existing = read();
        if (existing) {
            return existing;
        }
        Fs.mkdirSync(Path.dirname(file), { recursive: true, mode: 0o700 });
        const marker = randomBytes(32).toString('hex');
        try {
            Fs.writeFileSync(file, marker, { mode: 0o600, flag: 'wx' });
            return marker;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
                throw error;
            }
        }
        // Another process won the race, or an unusable marker was there: the file decides.
        const winner = read();
        if (winner) {
            return winner;
        }
        Fs.writeFileSync(file, marker, { mode: 0o600 });
        return marker;
    }
}

export default CloudIdentityService;
