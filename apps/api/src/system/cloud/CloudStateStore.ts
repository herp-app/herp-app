import { randomBytes } from 'node:crypto';
import * as Mongoose from 'mongoose';
import type { ICloudConnectPairing } from 'herp-types';
import type { CloudInstanceId, CloudPublicJwk } from 'herp-types/cloud';

/**
 * @file Cloud Connect's installation-local state in one MongoDB document: identity, pairing,
 * entitlement, the user count, the `instance-unknown` answers and the operator's tunnel switch.
 */

/** The instance identity's public half: the private key lives only in the key file (`cloud.keyPath`). */
export interface ICloudIdentityRecord {
    /** Minted once with `new HerpId('Instance')` and kept for good, across lost keys and re-pairing. */
    instanceId: CloudInstanceId;
    publicJwk: CloudPublicJwk;
    /** The RFC 7638 thumbprint of `publicJwk`; the key file must hold the key it names. */
    kid: string;
    /** When the current key was made. */
    createdAt: string;
}

/** The entitlement as last fetched; its state is derived from the token whenever it is read. */
export interface ICloudEntitlementRecord {
    /** The signed `herp-entitlement+jwt` exactly as cloud-api sent it. */
    token?: string;
    refreshedAt?: string;
    lastAttemptAt?: string;
    lastError?: string;
    /** The cloud answered `instance-revoked`. */
    revoked?: boolean;
}

/**
 * The cloud answered `instance-unknown`. The pairing is kept, and forgotten only when the operator
 * disconnects or the answer repeats over at least a day, so one confused answer never unpairs.
 */
export interface ICloudInstanceUnknownRecord {
    since: string;
    lastAt: string;
    count: number;
}

/** Everything Cloud Connect keeps in the database, in one document. */
export interface ICloudState {
    /** A random marker of this database; its digest is the fingerprint's `db`. */
    dbMarker?: string;
    identity?: ICloudIdentityRecord;
    pairing?: ICloudConnectPairing;
    entitlement?: ICloudEntitlementRecord;
    /** The billable users the last refresh reported. */
    activeUsers?: number;
    instanceUnknown?: ICloudInstanceUnknownRecord;
    /** The operator switched the tunnel off; absent means on. Kept when the pairing is forgotten. */
    tunnelDisabled?: boolean;
}

/** A change to the state: a value replaces its part, `null` removes it. */
export type CloudStateChanges = { [K in Exclude<keyof ICloudState, 'dbMarker'>]?: ICloudState[K] | null };

interface ICloudStateDocument extends ICloudState {
    _id: string;
}

const STATE_ID = 'cloud';

/**
 * Cloud Connect's installation-local state in MongoDB: one document in the dedicated collection
 * `_herp_cloud`.
 *
 * Runtime state, not configuration: it never goes to the yml (so not through MigrationService), and
 * it travels with a copy of the database but not with the configuration. A copy of the database
 * without the key file shows the identity as `key-missing` and never dials. Its own collection
 * rather than a part of `_herp_meta`, whose strict schema belongs to the migration ledger.
 */
class CloudStateStore {
    private static instance: CloudStateStore;

    private _model: Mongoose.Model<ICloudStateDocument>;
    private _initialized = false;

    public static getInstance(): CloudStateStore {
        if (!CloudStateStore.instance) {
            CloudStateStore.instance = new CloudStateStore();
        }
        return CloudStateStore.instance;
    }

    /** Initialize the Mongoose model. Must be called after the database connection is up. */
    public init(): void {
        if (this._initialized) {
            return;
        }

        // Strict throughout, so a field the schema does not know fails the write instead of
        // vanishing; subdocuments do not inherit the option.
        const subdocument = { _id: false, strict: 'throw' } as const;
        const publicJwk = new Mongoose.Schema({
            kty: { type: String, required: true },
            crv: { type: String, required: true },
            x: { type: String, required: true },
            y: { type: String, required: true },
        }, subdocument);
        const schema = new Mongoose.Schema({
            _id: { type: String, required: true },
            dbMarker: { type: String },
            identity: {
                type: new Mongoose.Schema({
                    instanceId: { type: String, required: true },
                    publicJwk: { type: publicJwk, required: true },
                    kid: { type: String, required: true },
                    createdAt: { type: String, required: true },
                }, subdocument),
            },
            pairing: {
                type: new Mongoose.Schema({
                    slug: { type: String, required: true },
                    accountId: { type: String, required: true },
                    accountName: { type: String, required: true },
                    label: { type: String, required: true },
                    pairedAt: { type: String, required: true },
                }, subdocument),
            },
            entitlement: {
                type: new Mongoose.Schema({
                    token: { type: String },
                    refreshedAt: { type: String },
                    lastAttemptAt: { type: String },
                    lastError: { type: String },
                    revoked: { type: Boolean },
                }, subdocument),
            },
            activeUsers: { type: Number },
            tunnelDisabled: { type: Boolean },
            instanceUnknown: {
                type: new Mongoose.Schema({
                    since: { type: String, required: true },
                    lastAt: { type: String, required: true },
                    count: { type: Number, required: true },
                }, subdocument),
            },
        }, { collection: '_herp_cloud', strict: 'throw', versionKey: false });

        try {
            this._model = Mongoose.model<ICloudStateDocument>('_herp_cloud');
        } catch {
            this._model = Mongoose.model<ICloudStateDocument>('_herp_cloud', schema);
        }
        this._initialized = true;
    }

    /** The whole state; empty before anything was kept. */
    public async load(): Promise<ICloudState> {
        this._ensureInitialized();
        const doc = await this._model.findById(STATE_ID).lean<ICloudStateDocument>();
        if (!doc) {
            return {};
        }
        const { _id: _ignored, ...state } = doc;
        return state;
    }

    /**
     * The database marker, made on first use and never changed. Made with a conditional upsert, so
     * two callers racing for it agree on one marker: the loser's insert fails on the singleton's
     * `_id`, and it reads the winner's.
     */
    public async ensureDbMarker(): Promise<string> {
        this._ensureInitialized();
        const existing = (await this.load()).dbMarker;
        if (existing) {
            return existing;
        }
        try {
            await this._model.updateOne(
                { _id: STATE_ID, dbMarker: { $exists: false } },
                { $set: { dbMarker: randomBytes(32).toString('hex') } },
                { upsert: true },
            );
        } catch (error) {
            if ((error as { code?: unknown }).code !== 11000) {
                throw error;
            }
        }
        const marker = (await this.load()).dbMarker;
        if (!marker) {
            throw new Error('The cloud database marker could not be stored.');
        }
        return marker;
    }

    /**
     * Applies `changes` in one write: each part given replaces its stored part, each `null` removes
     * it, and parts not named stay. Answers the state after the write.
     */
    public async update(changes: CloudStateChanges): Promise<ICloudState> {
        this._ensureInitialized();
        const $set: Record<string, unknown> = {};
        const $unset: Record<string, ''> = {};
        for (const [key, value] of Object.entries(changes)) {
            if (value === null) {
                $unset[key] = '';
            } else if (value !== undefined) {
                $set[key] = value;
            }
        }
        if (Object.keys($set).length > 0 || Object.keys($unset).length > 0) {
            await this._model.updateOne(
                { _id: STATE_ID },
                { ...(Object.keys($set).length > 0 ? { $set } : {}), ...(Object.keys($unset).length > 0 ? { $unset } : {}) },
                { upsert: true },
            );
        }
        return this.load();
    }

    /**
     * Forgets the pairing and everything that came with it (entitlement, user count, `instance-unknown`
     * answers). The identity and the database marker stay: the instance id is kept for good, and a
     * new pairing code pairs it again.
     */
    public async clearPairing(): Promise<ICloudState> {
        return this.update({ pairing: null, entitlement: null, activeUsers: null, instanceUnknown: null });
    }

    private _ensureInitialized(): void {
        if (!this._initialized) {
            throw new Error('CloudStateStore not initialized. Call init() first.');
        }
    }
}

export default CloudStateStore;
