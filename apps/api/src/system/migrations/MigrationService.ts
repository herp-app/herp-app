import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import { fileURLToPath } from 'node:url';
import type { IMigration, IVersionManifest } from 'herp-types';
import MigrationLoader from './MigrationLoader.js';
import MigrationTracker from './MigrationTracker.js';
import MigrationExecutor from './MigrationExecutor.js';
import type { MigrationProgress } from './MigrationExecutor.js';
import type MigrationAdapter from './MigrationAdapter.js';
import { consoleLog, consoleWarn } from '../utils/helper.js';
import FileAdapter from '../../adapters/FileAdapter.js';
import * as configs from '../../serverconfig/index.js';
import { isConfigOnlyMigration } from './migrationClassification.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);

/**
 * Central migration orchestrator. Singleton.
 * Coordinates loading, tracking, executing, and cleanup of migrations.
 */
class MigrationService {
    private static instance: MigrationService;

    private _loader: MigrationLoader;
    private _tracker: MigrationTracker;
    private _executor: MigrationExecutor;
    private _configurationsPath: string;

    private constructor() {
        this._loader = new MigrationLoader();
        this._tracker = new MigrationTracker();
        this._executor = new MigrationExecutor(this._tracker);
    }

    public static getInstance(): MigrationService {
        if (!MigrationService.instance) {
            MigrationService.instance = new MigrationService();
        }
        return MigrationService.instance;
    }


    /**
     * Registers a migration adapter (e.g. ConfigAdapter, MongoAdapter).
     * Call before init(). Adapters are executed in registration order.
     */
    public registerAdapter(adapter: MigrationAdapter): void {
        this._executor.registerAdapter(adapter);
    }


    /**
     * Main entry point. Call during startup after MongoAdapter.init().
     *
     * 1. Initialize tracker (Mongoose models)
     * 2. Load all migrations from disk
     * 3. Filter to only pending migrations
     * 4. Execute pending migrations through all adapters
     * 5. Check for version bumps and cleanup
     *
     * @param configurationsPath Optional override (used in tests). Defaults to serverconfig path.
     */
    public async init(configurationsPath?: string): Promise<void> {
        this._configurationsPath = configurationsPath
            ?? Path.join(__dirname, '/../../../', configs.getConfigurationManagement().path);

        // 1. Initialize tracker
        this._tracker.init();

        // 2. Load all migrations from disk
        const allMigrations = await this._loader.loadMigrations(this._configurationsPath);
        consoleLog(`Found ${allMigrations.length} migration(s) on disk`);

        // 3. Filter to pending only
        const pendingMigrations = await this._tracker.filterPending(allMigrations);

        if (pendingMigrations.length === 0) {
            consoleLog('No pending migrations');
        } else {
            consoleLog(`Executing ${pendingMigrations.length} pending migration(s)...`);

            // 4. Execute
            const appliedCount = await this._executor.execute(pendingMigrations);
            consoleLog(`Successfully applied ${appliedCount} migration(s)`);
        }

        // 5. Check for version bumps and cleanup
        await this._handleVersionBumps(this._configurationsPath);
    }


    /**
     * Creates and immediately applies a migration.
     * Used by the UI when a user makes structural changes.
     */
    public async applyMigration(migration: IMigration): Promise<void> {
        await this._executor.execute([migration]);
    }


    /**
     * Creates a migration file, saves it to disk, and applies it.
     * Used by the UI (Form Designer) when a user changes entity structure.
     * Returns null if the operations would not produce any changes.
     *
     * @returns The created migration, or null if no changes detected
     */
    public async createAndApplyMigration(
        bundle: string,
        source: string,
        label: string,
        operations: IMigration['operations'],
        onOperation?: MigrationProgress,
    ): Promise<IMigration | null> {
        // Check if operations would actually change anything
        const wouldChange = await this._executor.wouldOperationsChange(operations);
        if (!wouldChange) {
            consoleLog(`No changes detected for "${label}", skipping migration creation`);
            return null;
        }

        const sequence = await this._getNextSequence(bundle);

        const migration: IMigration = {
            _mid: `Migration.${bundle}.${sequence}`,
            source,
            sequence,
            bundle,
            label,
            operations,
        };

        // Save to disk
        await this._saveMigrationToDisk(migration);

        // Execute
        await this._executor.execute([migration], onOperation);

        await this._emitConfigChanges(operations);

        return migration;
    }


    /**
     * Apply operations without writing a migration for them.
     *
     * For state the caller already holds in another form: a service delivers its bundle as config
     * files, and the operations derived from them describe exactly what those files already say.
     * Persisting them would put the same information in the configuration tree twice, in a file
     * that then competes with the configs for being the truth — and the change history a migration
     * exists for is already covered by the service's version and its own repository.
     *
     * Nothing is tracked either: without a file on disk there is nothing a later boot could
     * re-apply, and no sequence number is consumed for a migration that does not exist.
     *
     * @returns whether anything was applied
     */
    public async applyConfigurationOperations(
        operations: IMigration['operations'],
        onOperation?: MigrationProgress,
    ): Promise<boolean> {
        if (!await this._executor.wouldOperationsChange(operations)) {
            return false;
        }

        await this._executor.applyOperations(operations, onOperation);
        await this._emitConfigChanges(operations);
        return true;
    }


    /**
     * Emit an EventLog change per touched config so the Resolver's per-hid `_cache` (and any other
     * listener, incl. the frontend) is invalidated without a restart. Every config write — designer
     * save, migration or service delivery — funnels through here, so this is the one place that
     * keeps the resolved-config cache coherent for ALL config types (display, form, fieldWidget,
     * layout, menu, dashboard, …). Without it, services update their own cache but the Resolver
     * keeps serving the stale embedded config (e.g. a display populates a just-edited widget from
     * the stale cache, so the change only shows after a restart). Best-effort: a failed/early-boot
     * EventLog just falls back to restart-time coherence.
     */
    private async _emitConfigChanges(operations: IMigration['operations']): Promise<void> {
        try {
            const { default: EventLogService } = await import('../eventLogs/EventLogService.js');
            for (const op of operations) {
                const hid = (op.params as { _hid?: unknown } | undefined)?._hid;
                if (typeof hid !== 'string') continue;
                const action = op.action.startsWith('remove') ? 'delete' : 'update';
                // Derive the config type from the operation verb
                // (ensureDisplay → display) so frontend listeners can subscribe
                // per type, e.g. useSystemEvents(['config','display'], …).
                const rawType = op.action.replace(/^(ensure|remove|create|add|rename)/, '');
                const type = rawType ? rawType.charAt(0).toLowerCase() + rawType.slice(1) : '';
                EventLogService.getInstance().emit({
                    source: type ? ['config', type] : ['config'],
                    action,
                    name: `config:${action}`,
                    payload: { data: hid },
                });
            }
        } catch {
            // EventLog unavailable — resolution still works; cache stays
            // restart-coherent only.
        }
    }


    /**
     * Returns the status of all migrations (on disk + in DB).
     */
    public async getStatus(): Promise<{
        onDisk: IMigration[];
        applied: Awaited<ReturnType<MigrationTracker['getAppliedMigrations']>>;
        pending: IMigration[];
    }> {
        const onDisk = await this._loader.loadMigrations(this._configurationsPath);
        const applied = await this._tracker.getAppliedMigrations();
        const pending = await this._tracker.filterPending(onDisk);
        return { onDisk, applied, pending };
    }


    /**
     * Checks version.yml against _herp_meta. On a bundle version bump, squashes that bundle's
     * config-only (idempotent-ensure) migrations — file + tracker entry — while leaving data
     * migrations (mutative, run-once) untouched so they are never re-applied.
     */
    private async _handleVersionBumps(configurationsPath: string): Promise<void> {
        const versionFilePath = Path.join(configurationsPath, 'version.yml');

        let diskManifest: IVersionManifest;
        try {
            const fileDataList = await FileAdapter.getInstance().readFile<IVersionManifest>(
                Path.dirname(versionFilePath),
                Path.parse(versionFilePath).name,
                'yml',
            );
            diskManifest = fileDataList[0]?.data;
        } catch {
            // No version.yml yet - nothing to do
            return;
        }

        if (!diskManifest) return;

        const dbManifest = await this._tracker.getVersionManifest();

        if (!dbManifest) {
            // First time: save current manifest to DB
            await this._tracker.setVersionManifest(diskManifest);
            return;
        }

        // Check each bundle for version bumps
        const allBundles = new Set([
            ...Object.keys(diskManifest.bundles || {}),
            ...Object.keys(dbManifest.bundles || {}),
        ]);

        for (const bundle of allBundles) {
            const diskVersion = diskManifest.bundles?.[bundle];
            const dbVersion = dbManifest.bundles?.[bundle];

            if (diskVersion && diskVersion !== dbVersion) {
                consoleLog(`Version bump detected for bundle "${bundle}": ${dbVersion || 'none'} → ${diskVersion}`);
                // Squash only config-only (idempotent) migrations; data migrations keep their file
                // and tracker entry so they stay run-once. File deletion and tracker clearing use
                // the same set of mids to stay in sync.
                const clearedMids = await this._cleanupMigrations(bundle, configurationsPath);
                await this._tracker.clearMigrations(clearedMids);
            }
        }

        // Check herp core version
        if (diskManifest.herp !== dbManifest.herp) {
            consoleLog(`HERP core version bump: ${dbManifest.herp} → ${diskManifest.herp}`);
        }

        // Update DB manifest to match disk
        await this._tracker.setVersionManifest(diskManifest);
    }


    /**
     * Deletes the CONFIG-ONLY migration files of a bundle from disk (the idempotent-ensure squash);
     * data-bearing migrations are left in place. Returns the `_mid`s of the files it deleted so the
     * caller can clear exactly those from the tracker.
     */
    private async _cleanupMigrations(bundle: string, configurationsPath: string): Promise<string[]> {
        const clearedMids: string[] = [];
        const migrationDirs = [
            Path.join(configurationsPath, bundle, 'migrations'),
            Path.join(configurationsPath, '_migrations'),
        ];

        for (const dir of migrationDirs) {
            try {
                await Fs.promises.access(dir, Fs.constants.F_OK);
            } catch {
                continue;
            }

            const entries = await Fs.promises.readdir(dir, { withFileTypes: true });
            for (const entry of entries) {
                if (entry.isFile() && entry.name.endsWith('.migration.yml')) {
                    const fullPath = Path.join(dir, entry.name);
                    try {
                        const content = await Fs.promises.readFile(fullPath, 'utf-8');
                        const parsed = yaml.load(content) as IMigration;
                        // Squash only config-only migrations of this bundle; keep data-bearing ones
                        // (their tracker entry is the run-once guard).
                        if (parsed?.bundle === bundle && isConfigOnlyMigration(parsed)) {
                            await Fs.promises.unlink(fullPath);
                            clearedMids.push(parsed._mid);
                            consoleLog(`Deleted config migration file: ${entry.name}`);
                        }
                    } catch (error) {
                        consoleWarn(`Failed to cleanup migration file ${fullPath}: ${error}`);
                    }
                }
            }
        }

        return clearedMids;
    }


    /**
     * Determines the next sequence number for a bundle.
     */
    private async _getNextSequence(bundle: string): Promise<number> {
        const allMigrations = await this._loader.loadMigrations(this._configurationsPath);
        const bundleMigrations = allMigrations.filter((m) => m.bundle === bundle);
        const applied = await this._tracker.getAppliedMigrations();
        const appliedForBundle = applied.filter((m) => m.bundle === bundle);

        const maxOnDisk = bundleMigrations.reduce((max, m) => Math.max(max, m.sequence), 0);
        const maxApplied = appliedForBundle.reduce((max, m) => Math.max(max, m.sequence), 0);

        return Math.max(maxOnDisk, maxApplied) + 1;
    }


    /**
     * Saves a migration to disk as a YAML file.
     */
    private async _saveMigrationToDisk(migration: IMigration): Promise<void> {
        const dirPath = Path.join(this._configurationsPath, migration.bundle, 'migrations');
        await Fs.promises.mkdir(dirPath, { recursive: true });

        const paddedSequence = String(migration.sequence).padStart(4, '0');
        const safeName = migration.label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)/g, '');
        const filename = `${paddedSequence}__${safeName}.migration.yml`;

        const fullPath = Path.join(dirPath, filename);
        await Fs.promises.writeFile(fullPath, yaml.dump(migration));
        consoleLog(`Migration file created: ${filename}`);
    }
}

export default MigrationService;
