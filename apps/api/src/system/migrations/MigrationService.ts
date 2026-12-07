import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import { fileURLToPath } from 'node:url';
import type { IMigration, IVersionManifest } from 'herp-types';
import AppError from '../apps/AppError.js';
import MigrationLoader from './MigrationLoader.js';
import MigrationTracker from './MigrationTracker.js';
import MigrationExecutor from './MigrationExecutor.js';
import type { MigrationProgress } from './MigrationExecutor.js';
import type MigrationAdapter from './MigrationAdapter.js';
import { consoleError, consoleLog, consoleWarn } from '../utils/helper.js';
import { configEvents } from './configEvents.js';
import FileAdapter from '../../adapters/FileAdapter.js';
import * as configs from '../../serverconfig/index.js';
import { isConfigOnlyMigration } from './migrationClassification.js';
import { configNameParamsOf, configNameProblems } from '../configTypes/configNames.js';
import { featureDocumentsInTree, type IFeatureDocumentInTree } from './configOperations/helpers.js';

/**
 * @file Runs the migrations of the configuration tree: every pending one at boot (on-demand ones
 * excepted), one on an operator's request (runMigration), and the version bookkeeping. Writes the
 * migrations designers and apps create — config-only ones only when writeEnsureMigrations is on —
 * into their bundle's folder, which a bundle that is no config name (configNames) never steers. A
 * migration created here one of whose operations names a config file by something that is no config
 * name — the params ConfigMigrationAdapter checks (configNameParamsOf) — is refused before anything
 * is written, its file and folder included; a file already on disk, run at boot or by runMigration,
 * is refused by the adapter operation by operation. It also lists the feature ymls of its tree
 * (featureYmlsInTree), which the delivery of an app reads once per run.
 */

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
    /**
     * The executor, for callers that need to ask what operations would do without running them.
     *
     * Exposed rather than proxied: a review classifies operations, and wrapping that in a method
     * here would only restate `classifyOperations` under a second name.
     */
    public get executor(): MigrationExecutor {
        return this._executor;
    }

    /**
     * The tracker, for callers that record applied work under an identity of their own — an app
     * update marks each shipped migration it ran, so a retry can skip what already happened.
     */
    public get tracker(): MigrationTracker {
        return this._tracker;
    }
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

        // 3. Filter to pending only. An on-demand migration is never a boot's business — only
        // runMigration runs it, when an operator asks.
        const bootMigrations = allMigrations.filter((migration) => migration.onDemand !== true);
        const pendingMigrations = await this._tracker.filterPending(bootMigrations);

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
     * Runs one migration from disk now, by its _mid, whatever its bookkeeping says.
     *
     * For an operator sequence that owns the order — a rebuild that must run some data
     * migrations only after an external sync — instead of a boot that replays whatever is
     * pending. Success marks the migration applied; a failure is returned, not recorded, so
     * a row the operator keeps as applied does not turn into a boot-killing retry.
     *
     * A boot runs its migrations before anything is cached; this run happens on a live server.
     * A script writes the database directly and emits no change event, so the role and user
     * caches are dropped afterwards — a role the script changed takes effect on the next request.
     */
    public async runMigration(mid: string): Promise<{ mid: string; label: string; applied: boolean; error?: string }> {
        this._tracker.init();
        const configurationsPath = this._configurationsPath
            ?? Path.join(__dirname, '/../../../', configs.getConfigurationManagement().path);
        const migration = (await this._loader.loadMigrations(configurationsPath)).find((m) => m._mid === mid);
        if (!migration) {
            throw new AppError('badData', `No migration "${mid}" on disk.`);
        }
        try {
            await this._executor.applyOperations(migration.operations, undefined, migration._sourcePath);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            consoleError(`Migration ${mid} failed on demand: ${message}`);
            return { mid, label: migration.label, applied: false, error: message };
        }
        await this._tracker.markApplied(migration);
        await this._dropPermissionCaches();
        return { mid, label: migration.label, applied: true };
    }


    /**
     * Forget every cached role, user and record: the Resolver cache has no expiry and the user
     * cache would serve the old roles for its lifetime. Imported on use — both sit far above the
     * migration layer.
     */
    private async _dropPermissionCaches(): Promise<void> {
        const [{ default: Resolver }, { default: UserService }] = await Promise.all([
            import('../resolver/Resolver.js'),
            import('../user/UserService.js'),
        ]);
        Resolver.clearCache();
        UserService.getInstance().clearUserCache();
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
     * Returns null if the operations would not produce any changes, or if they were config-only
     * and applied without a file (configurationManagement.writeEnsureMigrations off).
     *
     * @returns The created migration, or null if no file was written
     */
    public async createAndApplyMigration(
        bundle: string,
        source: string,
        label: string,
        operations: IMigration['operations'],
        onOperation?: MigrationProgress,
        options?: { reloadConfiguration?: boolean },
    ): Promise<IMigration | null> {
        // One at a time, whoever calls: _getNextSequence reads disk and tracker before the file is
        // written, so two concurrent saves — two designers, a designer racing an app install —
        // would mint the same sequence and the same _mid.
        return this._serialized(() => this._createAndApplyMigration(bundle, source, label, operations, onOperation, options));
    }

    /** All create-and-apply work chained; failures reach their caller, the chain itself never breaks. */
    private _applyChain: Promise<unknown> = Promise.resolve();

    private _serialized<T>(work: () => Promise<T>): Promise<T> {
        const next = this._applyChain.then(work, work);
        this._applyChain = next.catch(() => undefined);
        return next;
    }

    private async _createAndApplyMigration(
        bundle: string,
        source: string,
        label: string,
        operations: IMigration['operations'],
        onOperation?: MigrationProgress,
        options?: { reloadConfiguration?: boolean },
    ): Promise<IMigration | null> {
        // Asked of every operation before anything is written. Left to the adapter, a refusal would
        // come only after the operations before it ran and, where a migration file is kept, after
        // that file and its folder exist: the file is taken back out, the folder is not, and a crash
        // before the file is gone leaves a migration that fails every boot.
        this._refuseNonNames(label, operations);

        // Check if operations would actually change anything
        const wouldChange = await this._executor.wouldOperationsChange(operations);
        if (!wouldChange) {
            consoleLog(`No changes detected for "${label}", skipping migration creation`);
            return null;
        }

        // A config-only migration says nothing the ymls it writes do not already say: an instance
        // that receives those ymls is in this state without replaying anything. So its file is the
        // operator's choice (configurationManagement.writeEnsureMigrations), and without one it is
        // applied untracked, like applyConfigurationOperations. Anything that changes data keeps
        // its file — it is the only trace of a change another database still has to make.
        if (isConfigOnlyMigration({ operations }) && !configs.getWriteEnsureMigrations()) {
            await this._executor.applyOperations(operations, onOperation);
            if (options?.reloadConfiguration) {
                await this._reloadConfiguration();
            }
            await this._emitConfigChanges(operations);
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
        const savedPath = await this._saveMigrationToDisk(migration);

        // Execute. A failure takes the just-written file (and its tracker entry) back out: the file
        // was saved before running so the migration is real the moment it acts, but left behind it
        // would be re-offered at every boot, fail again, and wedge startup — the caller carries the
        // error, the file must not carry it forever.
        try {
            await this._executor.execute([migration], onOperation);
        } catch (error) {
            await Fs.promises.unlink(savedPath).catch(() => undefined);
            await this._tracker.clearMigrations([migration._mid]).catch(() => undefined);
            throw error;
        }

        // Off by default: a designer save already updated its own registry before calling this, and
        // rebuilding all of them on every keystroke-save would be an absurd price for nothing. A
        // caller that has no registry of its own — an app shipping migrations — asks for it.
        if (options?.reloadConfiguration) {
            await this._reloadConfiguration();
        }

        await this._emitConfigChanges(operations);

        return migration;
    }


    /**
     * Refuse a migration one of whose operations names a config file by something that is no config
     * name, with the params ConfigMigrationAdapter refuses it by (configNameParamsOf). An operation
     * no config operation implements, a data store's script, is left to its own adapter.
     */
    private _refuseNonNames(label: string, operations: IMigration['operations']): void {
        const problems = operations.flatMap(({ action, params }) => configNameProblems(params, configNameParamsOf(action))
            .map((problem) => `${action} ${problem}`));
        if (problems.length) {
            throw new Error(`Migration "${label}" refused: ${problems.join('; ')}`);
        }
    }


    /**
     * Apply operations without writing a migration for them.
     *
     * For state the caller already holds in another form: an app delivers its bundle as config
     * files, and the operations derived from them describe exactly what those files already say.
     * Persisting them would put the same information in the configuration tree twice, in a file
     * that then competes with the configs for being the truth — and the change history a migration
     * exists for is already covered by the app's version and its own repository.
     *
     * Nothing is tracked either: without a file on disk there is nothing a later boot could
     * re-apply, and no sequence number is consumed for a migration that does not exist.
     *
     * Only the operations that would change something are run, so a yml the delivery leaves as it
     * is is not rewritten and keeps its comments.
     *
     * @returns whether anything was applied
     */
    public async applyConfigurationOperations(
        operations: IMigration['operations'],
        onOperation?: MigrationProgress,
    ): Promise<boolean> {
        // Only the operations that change something run. A delivery ships every object of its
        // bundle every time, and an ensure rewrites the yml it names: running all of them because
        // one changed rewrote every file, and a rewritten yml loses the comments an operator keeps
        // in it. An operation the detectors cannot judge counts as a change and runs.
        const kinds = await this._executor.classifyOperations(operations);
        const changing = operations.filter((_operation, index) => kinds[index] !== 'unchanged');
        if (changing.length === 0) {
            return false;
        }

        await this._executor.applyOperations(changing, onOperation);

        // Unconditional here, unlike above: this method exists for callers that produce config files
        // and nothing else — an app delivering its bundle — so there is no registry that already
        // knows. Before the emit, never after: an observer that refetched on the event while the
        // registries were still the old ones would cache that answer, and the web client holds
        // configuration queries with staleTime Infinity.
        await this._reloadConfiguration();
        await this._emitConfigChanges(changing);
        return true;
    }


    /**
     * Bring the registries in line with the files these operations just wrote.
     *
     * Never fatal: the operations succeeded, the configuration on disk is correct, and a failure
     * here costs a restart rather than the change itself.
     */
    private async _reloadConfiguration(): Promise<void> {
        try {
            const { default: ConfigurationDAO } = await import('../configurations/ConfigurationDAO.js');

            // Only when this migration wrote into the tree the registries are actually built from.
            // The two are the same directory in a running instance, but the path is injectable —
            // a capture tool or a test points the executor at a directory of its own, and rebuilding
            // the live registries because something happened somewhere else would be wrong twice
            // over: pointless, and a rebuild writes back (a config missing an `_hid` gets one), so it
            // would edit files the caller never asked about.
            if (Path.resolve(this._configurationsPath) !== Path.resolve(ConfigurationDAO.getInstance().configurationDir)) {
                return;
            }

            const { default: ConfigurationReloadService } = await import('../configurations/ConfigurationReloadService.js');
            await ConfigurationReloadService.getInstance().reload();
        } catch (e) {
            consoleError('Reloading the configuration after a migration failed', e);
        }
    }


    /**
     * Announce every configuration this run touched.
     *
     * One source pattern for the whole system: `[type, bundleName, name]`, the same whether the
     * change came from a designer, from an app delivering its bundle, or from an operator editing
     * a yml and asking for a reload. Where the change came from is not something a listener should
     * have to care about, and `useSystemEvents` matches on a prefix — so `["menu"]` follows every
     * menu, `["menu","his"]` one bundle's, `["menu","his","shipping"]` a single one.
     *
     * Every config write funnels through this class, which is why this is the only emitter that has
     * to exist. It runs *after* the registries have been brought in line, so the event means "come
     * and get it" rather than "something is about to change".
     *
     * Best-effort: a failed or too-early EventLog costs a restart, not the change.
     */
    private async _emitConfigChanges(operations: IMigration['operations']): Promise<void> {
        try {
            const { default: EventLogService } = await import('../eventLogs/EventLogService.js');
            for (const op of operations) {
                // One operation can change two objects — adding a field writes the field and
                // changes the entity that lists it — and each gets its own announcement.
                for (const event of configEvents(op)) {
                    EventLogService.getInstance().emit({
                        source: event.source,
                        action: event.action,
                        name: `${event.source[0]}:${event.action}`,
                        // Only ever a hid. It is also the last segment of the source, so a listener
                        // keyed by path and one keyed by hid are both served; where the operation
                        // names none, the path is the only identity there is.
                        ...event.hid ? { payload: { data: event.hid } } : {},
                    });
                }
            }
        } catch {
            // EventLog unavailable — resolution still works; cache stays
            // restart-coherent only.
        }
    }


    /**
     * Every feature yml in the configuration tree, live or marked deleted, whether it builds or not:
     * the scan the writers make to find the folder of a feature (featureDocumentsInTree). Read from
     * the disk, so it also sees a run that broke after it wrote a feature yml, while the
     * registries are still stale. A tree that cannot be read holds none.
     */
    public async featureYmlsInTree(): Promise<Array<Omit<IFeatureDocumentInTree, 'data'>>> {
        const found = await featureDocumentsInTree({ configurationsPath: this._configurationsPath, fileAdapter: FileAdapter.getInstance() });
        return found.map(({ hid, bundle, deleted, path }) => ({ hid, bundle, deleted, path }));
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

        if (!diskManifest) { return; }

        const dbManifest = await this._tracker.getVersionManifest();

        if (!dbManifest) {
            // First time: save current manifest to DB. The apps map is environment-local (what
            // THIS environment completed) — a version.yml that travelled with a deploy must never
            // seed it.
            await this._tracker.setVersionManifest({ ...diskManifest, apps: {} });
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

        // Update DB manifest to match disk — but the apps map stays the DB's: it records what
        // this environment completed, which no deployed file knows.
        await this._tracker.setVersionManifest({ ...diskManifest, apps: dbManifest.apps ?? {} });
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
     * Saves a migration to disk as a YAML file, in `<bundle>/migrations/`: a bundle that is no config
     * name is refused before anything is written, as the bundle of a config operation is.
     *
     * @returns the full path it was written to, so a failed execution can take it back out
     */
    private async _saveMigrationToDisk(migration: IMigration): Promise<string> {
        const problems = configNameProblems({ bundle: migration.bundle }, ['bundle']);
        if (problems.length) {
            throw new Error(`Migration "${migration.label}" refused: ${problems.join('; ')}`);
        }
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
        return fullPath;
    }
}

export default MigrationService;
