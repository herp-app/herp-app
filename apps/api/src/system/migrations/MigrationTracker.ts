import * as Mongoose from 'mongoose';
import type { IMigration, IMigrationStatus, IVersionManifest } from 'herp-types';
import { consoleLog } from '../utils/helper.js';


/**
 * Tracks which migrations have been applied and manages the version manifest.
 * Uses its own Mongoose models for _herp_migrations and _herp_meta collections.
 */
class MigrationTracker {

    private _MigrationStatus: Mongoose.Model<IMigrationStatus>;
    private _VersionManifest: Mongoose.Model<IVersionManifest>;
    private _initialized: boolean = false;


    /**
     * Initializes the Mongoose models. Must be called after MongoAdapter.init().
     */
    public init() {
        if (this._initialized) return;

        const migrationStatusSchema = new Mongoose.Schema({
            _mid: { type: String, required: true, unique: true },
            source: { type: String, required: true },
            sequence: { type: Number, required: true },
            bundle: { type: String, required: true },
            status: { type: String, enum: ['applied', 'failed'], required: true },
            appliedAt: { type: Date, required: true },
            error: { type: String, default: null },
        }, { collection: '_herp_migrations' });

        const versionManifestSchema = new Mongoose.Schema({
            herp: { type: String, required: true },
            bundles: { type: Mongoose.Schema.Types.Mixed, default: {} },
            services: { type: Mongoose.Schema.Types.Mixed, default: {} },
        }, { collection: '_herp_meta' });

        // Use try/catch to avoid "Cannot overwrite model" errors
        try {
            this._MigrationStatus = Mongoose.model<IMigrationStatus>('_herp_migrations');
        } catch {
            this._MigrationStatus = Mongoose.model<IMigrationStatus>('_herp_migrations', migrationStatusSchema);
        }

        try {
            this._VersionManifest = Mongoose.model<IVersionManifest>('_herp_meta');
        } catch {
            this._VersionManifest = Mongoose.model<IVersionManifest>('_herp_meta', versionManifestSchema);
        }

        this._initialized = true;
    }


    /**
     * Returns all applied migrations from the database.
     */
    public async getAppliedMigrations(): Promise<IMigrationStatus[]> {
        this._ensureInitialized();
        const docs = await this._MigrationStatus.find({ status: 'applied' }).lean();
        return docs as IMigrationStatus[];
    }


    /**
     * Checks if a specific migration has already been applied.
     */
    public async isApplied(mid: string): Promise<boolean> {
        this._ensureInitialized();
        const doc = await this._MigrationStatus.findOne({ _mid: mid, status: 'applied' }).lean();
        return doc !== null;
    }


    /**
     * Marks a migration as successfully applied.
     */
    public async markApplied(migration: IMigration): Promise<void> {
        this._ensureInitialized();
        await this._MigrationStatus.updateOne(
            { _mid: migration._mid },
            {
                $set: {
                    _mid: migration._mid,
                    source: migration.source,
                    sequence: migration.sequence,
                    bundle: migration.bundle,
                    status: 'applied',
                    appliedAt: new Date(),
                    error: null,
                },
            },
            { upsert: true },
        );
        consoleLog(`Migration applied: ${migration._mid} (${migration.label})`);
    }


    /**
     * Marks a migration as failed with error details.
     */
    public async markFailed(migration: IMigration, error: string): Promise<void> {
        this._ensureInitialized();
        await this._MigrationStatus.updateOne(
            { _mid: migration._mid },
            {
                $set: {
                    _mid: migration._mid,
                    source: migration.source,
                    sequence: migration.sequence,
                    bundle: migration.bundle,
                    status: 'failed',
                    appliedAt: new Date(),
                    error,
                },
            },
            { upsert: true },
        );
    }


    /**
     * Returns the version manifest from _herp_meta.
     * Returns null if no manifest exists (fresh install).
     */
    public async getVersionManifest(): Promise<IVersionManifest | null> {
        this._ensureInitialized();
        const doc = await this._VersionManifest.findOne().lean();
        return doc as IVersionManifest | null;
    }


    /**
     * Updates the version manifest. Creates it if it doesn't exist.
     */
    public async setVersionManifest(manifest: IVersionManifest): Promise<void> {
        this._ensureInitialized();
        const existing = await this._VersionManifest.findOne();
        if (existing) {
            await this._VersionManifest.updateOne({}, { $set: manifest });
        } else {
            await this._VersionManifest.create(manifest);
        }
    }


    /**
     * Removes migration tracking entries for a specific bundle.
     * Reserved for a full uninstall (removing an entire bundle's history).
     */
    public async clearMigrationsForBundle(bundle: string): Promise<number> {
        this._ensureInitialized();
        const result = await this._MigrationStatus.deleteMany({ bundle });
        return result.deletedCount;
    }


    /**
     * Removes specific migration tracking entries by mid. Used by the version-bump squash to forget
     * only config-only migrations, leaving data migrations' run-once entries intact.
     */
    public async clearMigrations(mids: string[]): Promise<number> {
        this._ensureInitialized();
        if (mids.length === 0) {
            return 0;
        }
        const result = await this._MigrationStatus.deleteMany({ _mid: { $in: mids } });
        return result.deletedCount;
    }


    /**
     * Filters a list of migrations to only those that haven't been applied yet.
     */
    public async filterPending(migrations: IMigration[]): Promise<IMigration[]> {
        this._ensureInitialized();
        const applied = await this.getAppliedMigrations();
        const appliedMids = new Set(applied.map((m) => m._mid));
        return migrations.filter((m) => !appliedMids.has(m._mid));
    }


    private _ensureInitialized() {
        if (!this._initialized) {
            throw new Error('MigrationTracker not initialized. Call init() first.');
        }
    }
}

export default MigrationTracker;
