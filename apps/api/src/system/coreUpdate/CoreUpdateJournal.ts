import * as Mongoose from 'mongoose';
import type { CoreUpdateRunState, ICoreUpdateRun } from 'herp-types';
import ServiceError from '../microservices/ServiceError.js';

/** The journal document — the run plus the consent checksum, which never leaves the server. */
interface ICoreUpdateRunDocument extends ICoreUpdateRun {
    checksum: string;
}

const ACTIVE_STATES: ReadonlyArray<CoreUpdateRunState> = ['reviewed', 'migrating', 'swapping'];

/**
 * The state of a core update that must survive the process it kills.
 *
 * A service update's run state lives on the service record; the core has no record, and its
 * update ends with the process dying mid-run. The journal is the thread across that gap: the old
 * core arms and advances it, the *new* core closes it at boot — `done` when the version that
 * came up is the one the run was for, `failed` when the old version is what answered.
 *
 * Mongo rather than a configuration on purpose: this is runtime bookkeeping like the migration
 * ledger it lives next to, not an operator-editable configuration.
 */
class CoreUpdateJournal {
    private static instance: CoreUpdateJournal;

    private _model: Mongoose.Model<ICoreUpdateRunDocument>;
    private _initialized = false;

    public static getInstance(): CoreUpdateJournal {
        if (!CoreUpdateJournal.instance) {
            CoreUpdateJournal.instance = new CoreUpdateJournal();
        }
        return CoreUpdateJournal.instance;
    }

    /** Initialize the Mongoose model. Must be called after MongoAdapter.init(). */
    public init(): void {
        if (this._initialized) {
            return;
        }

        const schema = new Mongoose.Schema({
            fromVersion: { type: String, required: true },
            toVersion: { type: String, required: true },
            checksum: { type: String, required: true },
            state: { type: String, enum: ['reviewed', 'migrating', 'swapping', 'done', 'failed'], required: true },
            error: { type: String, default: null },
            startedAt: { type: String, required: true },
            finishedAt: { type: String, default: null },
        }, { collection: '_herp_update_runs' });

        try {
            this._model = Mongoose.model<ICoreUpdateRunDocument>('_herp_update_runs');
        } catch {
            this._model = Mongoose.model<ICoreUpdateRunDocument>('_herp_update_runs', schema);
        }
        this._initialized = true;
    }

    /**
     * Arm a run: consent given for exactly this payload (checksum) and this version.
     *
     * A run past the review (migrating/swapping) is never replaced — that one is executing. A
     * previous `reviewed` run is: reviewing again simply re-arms, the way a service's
     * `updateChecksum` is overwritten by a fresh review.
     */
    public async arm(fromVersion: string, toVersion: string, checksum: string): Promise<void> {
        this._ensureInitialized();
        const active = await this.getActive();
        if (active && active.state !== 'reviewed') {
            throw new ServiceError('badData', 'A core update is already running — it has to finish or fail before a new one is reviewed.');
        }

        if (active) {
            await this._model.updateOne(
                { state: 'reviewed' },
                { $set: { fromVersion, toVersion, checksum, startedAt: new Date().toISOString(), error: null } },
            );
            return;
        }
        await this._model.create({
            fromVersion,
            toVersion,
            checksum,
            state: 'reviewed',
            startedAt: new Date().toISOString(),
        });
    }

    /** The run that is not finished yet, when one exists. */
    public async getActive(): Promise<ICoreUpdateRunDocument | null> {
        this._ensureInitialized();
        const doc = await this._model.findOne({ state: { $in: [...ACTIVE_STATES] } }).sort({ startedAt: -1 }).lean();
        return doc as ICoreUpdateRunDocument | null;
    }

    /** The most recent run, finished or not — what the status endpoint reports. */
    public async getLast(): Promise<ICoreUpdateRun | undefined> {
        this._ensureInitialized();
        const doc = await this._model.findOne().sort({ startedAt: -1 }).lean() as ICoreUpdateRunDocument | null;
        if (!doc) {
            return undefined;
        }
        const { checksum: _checksum, ...run } = doc;
        return {
            fromVersion: run.fromVersion,
            toVersion: run.toVersion,
            state: run.state,
            error: run.error ?? undefined,
            startedAt: run.startedAt,
            finishedAt: run.finishedAt ?? undefined,
        };
    }

    /** Advance the active run. */
    public async setState(state: Extract<CoreUpdateRunState, 'migrating' | 'swapping'>): Promise<void> {
        this._ensureInitialized();
        await this._model.updateOne(
            { state: { $in: [...ACTIVE_STATES] } },
            { $set: { state } },
        );
    }

    /** Finish the active run — done or failed, with the reason when there is one. */
    public async finish(state: Extract<CoreUpdateRunState, 'done' | 'failed'>, error?: string): Promise<void> {
        this._ensureInitialized();
        await this._model.updateOne(
            { state: { $in: [...ACTIVE_STATES] } },
            { $set: { state, error: error ?? null, finishedAt: new Date().toISOString() } },
        );
    }

    private _ensureInitialized(): void {
        if (!this._initialized) {
            throw new Error('CoreUpdateJournal not initialized. Call init() first.');
        }
    }
}

export default CoreUpdateJournal;
