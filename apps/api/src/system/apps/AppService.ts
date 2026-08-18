import type { IApp } from './App.js';
import type { IListResponse, IListSort } from '../utils/query/IQuery.js';
import type { IPermission } from '../permissions/Permission.js';
import type { IAppTaskResponse, IAppHealth, IAppHealthStatus, IAppIcon, IAppManifestIngress, IAppMigration, IAppPublishedPort, IAppRelease, IAppReleaseImage, IAppManifest } from 'herp-types';
import { Readable } from 'node:stream';
import AssetService from '../assets/AssetService.js';
import AssetTypeService from '../assetTypes/AssetTypeService.js';
import { IMAGE_ASSET_TYPE } from '../assetTypes/AssetTypeSystemConfigurations.js';
import ThumbnailService from '../assets/ThumbnailService.js';
import MongoAdapter from '../../adapters/MongoAdapter.js';
import ConfigurationService from '../configurations/ConfigurationService.js';
import { setConfiguration } from '../configurations/ConfigurationUtils.js';
import _ from 'lodash';
import App from './App.js';
import AppSchema from './AppSchema.js';
import { createHash } from 'node:crypto';
import Semver from 'semver';
import * as Generator from 'generate-password';
import ConfigurationDAO from '../configurations/ConfigurationDAO.js';
import Axios from 'axios';
import AppError from './AppError.js';
import DataError from '../systemLogMessages/DataError.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import type { SystemLogVariant } from '../systemLogMessages/SystemLogMessageError.js';
import { AppInstallSchema } from './AppInstallSchema.js';
import UserService from '../user/UserService.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import { consoleError, consoleLog, consoleWarn } from '../utils/helper.js';
import { buildQueryParameters } from '../utils/query/QueryUtils.js';
import { Query } from 'mingo';
import Filter from '../filters/Filter.js';
import ContentService from '../content/ContentService.js';
import { applyAppMigrations, selectMigrations, validateAppMigrations } from './applyAppMigrations.js';
import MigrationService from '../migrations/MigrationService.js';
import { selectReleases } from './appReleases.js';
import { applyAppConfigurations } from './applyAppConfigurations.js';
import AppInstallDocumentService, { UNINSTALL_STEPS, UPDATE_STEPS } from './AppInstallDocument.js';
import { validateAppConfigurations } from './validateAppConfigurations.js';
import { appConfigurationChanges } from './appConfigurationChanges.js';
import type { IInstallationRead } from './installationSource.js';
import { readFromEndpoint, readFromImage, readManifestFromImage } from './installationSource.js';
import { hasAppCredentials, internalApiAddress, removeAppCredentials, appConfigDirectory, writeAppCredentials } from './appCredentials.js';
import { DEFAULT_CONFIGURATION_PATH, MANIFEST_FILE, releaseImageRefsOf, APP_NAME_PATTERN } from 'herp-types/app';
import ContainerRuntimeService from './runtime/ContainerRuntimeService.js';
import type { ContainerSpec, IContainerRuntime } from './runtime/ContainerRuntime.js';
import { getContainerRuntimeConfig, getServerConfigs } from '../../serverconfig/index.js';
import * as Path from 'path';
import { mkdir } from 'fs/promises';
// Deferred use only (called inside methods) — the import cycle
// NodeTypeService → AppService is safe at module evaluation time.
import NodeTypeService from '../workflows/engine/NodeTypeService.js';
// Deferred use only (called inside methods) — the import cycle
// CoreUpdateService → AppService is safe at module evaluation time.
import CoreUpdateService from '../coreUpdate/CoreUpdateService.js';
import { CORE_CANDIDATE_CONTAINER, CORE_UPDATER_CONTAINER } from '../coreUpdate/coreBoot.js';

export interface IAppInstallation {
    configurations: Array<{
        type: string;
        name: string;
    }>;
    permissions: Array<IPermission>;
    migrations?: Array<IAppMigration>;
    /** Raw release notes, all the app knows about; the core picks the range it needs. */
    releases?: Array<IAppRelease>;
}

/** Status of a single provisioning step, rendered as a coloured icon in the add dialog. */
export type ProvisionStepStatus = 'pending' | 'running' | 'done' | 'error';

/** One step of adding a managed app (pull → read → record). */
export interface IProvisionStep {
    key: 'pull' | 'read' | 'record';
    label: string;
    status: ProvisionStepStatus;
}

/** The polled view of an in-progress managed-app add: an ordered, persistent step list plus a
 *  human-readable log, so the UI can show what happened in which order and surface error texts. */
export interface IProvisionView {
    id: string;
    alias: string;
    steps: Array<IProvisionStep>;
    logs: Array<string>;
    overall: 'running' | 'registered' | 'failed';
    serviceId?: string;
}

/** Internal provisioning record, advanced by the background job. */
interface IProvisionRecord {
    id: string;
    alias: string;
    image: string;
    pull: ProvisionStepStatus;
    read: ProvisionStepStatus;
    record: ProvisionStepStatus;
    logs: Array<string>;
    appHid?: string;
    error?: string;
}

/**
 * The port a managed container serves on.
 *
 * The SDK's default, and therefore what an image that says nothing else listens on. The core has to
 * decide this before the app runs — it writes the address into the record and, in dev, publishes
 * the port — so it is a convention rather than something discovered. An app that wants another
 * one overrides `service__server__port`, and then this is the wrong number: worth making
 * per-app the day one of them needs it.
 */
const MANAGED_APP_PORT = 6100;

/** What an app is allowed to change about itself by registering again. Everything outside this
 *  list belongs to the operator or to the core's own bookkeeping. */
const REGISTRATION_OWNED_FIELDS = ['label', 'description', 'version', 'host', 'port', 'endpoints'] as const;

/** What a *managed* app may still say. Its address is the core's — it assigned the alias and
 *  published the port — and its identity came out of the image before the container ran. What is
 *  left is what only a running process knows: the version that actually came up, and the endpoints
 *  it serves. */
const MANAGED_REGISTRATION_FIELDS = ['version', 'endpoints'] as const;

/**
 * Service singleton to work with apps
 *
 * @class AppService
 */
class AppService {
    private static instance: AppService;

    private _apps: Array<App> = [];

    /** In-progress / recently-finished managed-app adds, keyed by provisioning id (the alias). */
    private _provisionings: Map<string, IProvisionRecord> = new Map();
    /** Background provisioning promises, kept so tests can await a job deterministically. */
    private _provisioningJobs: Map<string, Promise<void>> = new Map();
    /** Apps with an install or update in flight. One writer per app: a second request
     *  interleaving with the first would double the user step, race the migration sequence and
     *  corrupt the shared install document — the live document lets the second admin watch instead. */
    private _activeRuns: Set<string> = new Set();

    /** When each app last registered itself — the freshness the candidate gate requires. */
    private _registrationTimes: Map<string, number> = new Map();

    /** The aggregate pending-updates answer, cached briefly: the managed half reads an image
     *  manifest from the docker host per app, and the list polls. */
    private _pendingUpdatesCache?: { at: number; updates: Array<{ appHid: string; version: string }> };
    /** Bumped on every invalidation — a recompute that started before the bump must not re-cache
     *  its pre-change answer over a fresher one (last-writer-wins race). */
    private _pendingUpdatesGeneration = 0;

    /** Drop the aggregate answer AND outdate every recompute already in flight. */
    private _invalidatePendingUpdates(): void {
        this._pendingUpdatesGeneration += 1;
        this._pendingUpdatesCache = undefined;
    }
    /** The hourly discovery sweep's timer, when configured. */
    private _updateCheckTimer?: ReturnType<typeof setInterval>;

    private get _runtime(): IContainerRuntime {
        return ContainerRuntimeService.getInstance().runtime;
    }

    public static getInstance(): AppService {
        if (!AppService.instance) {
            AppService.instance = new AppService();
        }

        return AppService.instance;
    }

    public async init() {
        // Load apps from configurations
        const configurationService = ConfigurationService.getInstance();
        const configApp = await configurationService.getConfigurationsByType('app');
        for (const configuration of configApp) {
            await setConfiguration<IApp, AppSchema, App>(
                configuration as IApp,
                new AppSchema(),
                this._apps,
                app => app.name === (configuration as IApp).name && app.bundle.toString() === (configuration as IApp).bundle.toString(),
            );
        }

        // A core that died while an update waited on its candidate leaves a "<alias>-next"
        // container running with nobody left to remove it — and it keeps re-registering a version
        // that is not installed. Sweep the known names at boot, best-effort.
        if (this._runtime.available) {
            for (const app of this._apps) {
                if (app.values.managed) {
                    await this._runtime.remove(`${this._serviceAlias(app)}-next`).catch(() => undefined);
                }
            }
        }

        // Installs that predate the environment-local completion marker get it seeded from the
        // record: nothing could have yml-deployed before the marker existed, so what the record
        // says installed IS what this environment completed.
        await this._seedLocalServiceVersions();

        // The hourly discovery: without it a managed app never learns about a newer version
        // unless the operator asks by hand. `updateCheckIntervalMs: 0` turns it off.
        const interval = Number(getContainerRuntimeConfig().updateCheckIntervalMs ?? 3_600_000);
        if (this._updateCheckTimer) {
            clearInterval(this._updateCheckTimer);
            this._updateCheckTimer = undefined;
        }
        if (interval > 0 && this._runtime.available) {
            this._updateCheckTimer = setInterval(() => {
                void this.checkAllForUpdates();
            }, interval);
            // Never the reason the process stays alive.
            this._updateCheckTimer.unref?.();
        }
    }


    /**
     * The environment-local completion marker: what THIS environment last finished for an app.
     * Best-effort on purpose — bookkeeping must never fail a run; a missed write is corrected by
     * the next completed run or the boot seeding.
     */
    private async _recordLocalServiceVersion(name: unknown, version: unknown): Promise<void> {
        const app = String(name ?? '');
        const value = String(version ?? '');
        if (!app || !value) {
            return;
        }
        await MigrationService.getInstance().tracker.setAppVersion(app, value).catch((e) =>
            consoleWarn(`Recording the completed version of "${app}" failed: ${e instanceof Error ? e.message : String(e)}`));
    }


    /** Seed markers for installed records that have none yet. Tolerant: no tracker, no seeding. */
    private async _seedLocalServiceVersions(): Promise<void> {
        for (const record of this._apps) {
            if (!record.values.installed) {
                continue;
            }
            const name = String(record.values.name ?? '');
            const version = String(record.values.installedVersion ?? record.values.version ?? '');
            if (!name || !version) {
                continue;
            }
            try {
                const tracker = MigrationService.getInstance().tracker;
                if (await tracker.getAppVersion(name) === undefined) {
                    await tracker.setAppVersion(name, version);
                }
            } catch (e) {
                // Per app, not a bail-out: one transient read must not cost the others their
                // marker until the next restart.
                consoleWarn(`Seeding the completed-version marker of "${name}" failed: ${e instanceof Error ? e.message : String(e)}`);
                continue;
            }
        }
    }


    /** The kept background job, so tests and callers can await what boot fired. */
    private _reconcileJob: Promise<void> | undefined;

    /**
     * Reconcile speaks through the system log — an unattended boot has no operator at the console,
     * and a skip nobody can find is indistinguishable from a success. Console output rides along
     * for development; the log write itself must never be the reason a convergence fails.
     */
    private _reconcileLog(variant: SystemLogVariant, message: string): void {
        (variant === 'error' ? consoleError : variant === 'warning' ? consoleWarn : consoleLog)(message);
        try {
            SystemLogMessageService.getInstance().log({ message, variant, source: 'server', details: 'app reconcile' });
        } catch {
            // Logging is bookkeeping.
        }
    }

    /** Boot's entry: fire-and-forget, never throws — failures are per-app log entries. */
    public reconcileInBackground(): void {
        this._reconcileJob = this.reconcileServices().catch(() => undefined);
    }

    /** Await the background reconcile, if one was fired. */
    public awaitReconcile(): Promise<void> {
        return this._reconcileJob ?? Promise.resolve();
    }

    /**
     * Converge every managed record to what its deployed yml prescribes — the application-builder
     * flow: consent in a test environment, deploy only the configuration tree, restart. A record
     * that claims installed into a fresh environment is installed; one whose environment completed
     * an older version than it prescribes is updated. Both run the ordinary machinery under the
     * consent that TRAVELLED with the record — the deploy is the review, and nothing the recorded
     * checksum does not cover is ever applied.
     *
     * Never throws: each app converges (or fails) on its own, and a failure is a log line plus
     * an untouched record — the operator's UI paths all still work.
     */
    public async reconcileServices(): Promise<void> {
        if (getContainerRuntimeConfig().reconcileOnBoot === false || !this._runtime.available) {
            return;
        }
        for (const record of [...this._apps]) {
            const values = record.values;
            if (!values.managed || !values.installed || !String(values.image ?? '')) {
                continue;
            }
            try {
                await this._exclusively(record._hid.toString(), () => this._reconcileService(record._hid.toString()));
            } catch (e) {
                // Also lands here when another run holds the app — that run IS the newer truth.
                this._reconcileLog('error', `Reconcile of "${values.name}" did not complete: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
    }


    /** One app's convergence. Runs inside {@link _exclusively}; throws to the loop's log. */
    private async _reconcileService(id: string): Promise<void> {
        const app = this._getAppById(id);
        const values = app.values;
        const name = String(values.name ?? '');
        const target = String(values.installedVersion ?? values.version ?? '');
        if (!target || !String(values.installationChecksum ?? '')) {
            this._reconcileLog('warning', `Reconcile of "${name}": the record carries no ${target ? 'consent' : 'version'} — nothing to converge under.`);
            return;
        }

        // What THIS environment has: the app user, the handed-over credentials, and the
        // completion marker. None of the three travels with a configuration deploy.
        const email = `${name}@herp.app`;
        const users = await UserService.getInstance().countUsersWithEmail(email);
        if (users > 1) {
            this._reconcileLog('error', `Reconcile of "${name}": ${users} users carry ${email} — leftovers an operator has to clean up first.`);
            return;
        }
        const credentials = await hasAppCredentials(this._serviceAlias(app));
        const local = await MigrationService.getInstance().tracker.getAppVersion(name).catch(() => undefined);

        const behind = local !== undefined && Boolean(Semver.valid(local)) && Boolean(Semver.valid(target))
            && Semver.lt(local, target);
        // The user is the authoritative fresh-environment marker. Missing credentials alone route
        // to a reinstall ONLY when the environment is not behind: a behind one runs its update
        // first — its data migrations must not be skipped over a broken file — and the NEXT sweep,
        // level then, repairs the credentials through the install path's reuse branch.
        const freshEnvironment = users === 0 || (!credentials && !behind);

        if (!freshEnvironment && !behind) {
            await this._ensureContainerPresent(id);
            return;
        }

        // The image is what everything is read from and verified against — pulled first, so a
        // registry that is down becomes one warning instead of a half-run.
        await this._runtime.pull(String(values.image));

        if (freshEnvironment) {
            const reason = users === 0 ? 'no app user' : 'no handed-over credentials';
            this._reconcileLog('info', `Reconciling "${name}": the record claims installed, this environment has ${reason} — installing under the recorded consent.`);
            await this._performInstall(id, true);
            this._reconcileLog('success', `Reconciled "${name}": installed at ${target}.`);
        } else {
            if (!credentials) {
                this._reconcileLog('warning', `Reconciling "${name}": its credentials file is missing or unreadable — updating first, the next sweep reissues the credentials.`);
            }
            this._reconcileLog('info', `Reconciling "${name}": this environment completed ${local}, the record prescribes ${target} — updating under the recorded consent.`);
            await this._performUpdate(id, { fromVersion: local });
            this._reconcileLog('success', `Reconciled "${name}": updated ${local} → ${target}.`);
        }
    }


    /**
     * An in-sync record whose container is gone (pruned host, crashed daemon): bring it back —
     * but only when the image on this host still IS the installed version AND still hashes to the
     * recorded consent. The hourly sweep moves tags without an operator watching, so unlike the
     * operator-invoked redeploy this start trusts nothing it has not verified. Anything else is an
     * update and belongs to the operator's review.
     */
    private async _ensureContainerPresent(id: string): Promise<void> {
        const app = this._getAppById(id);
        const containerId = String(app.values.containerId ?? '');
        if (containerId && await this._runtime.inspect(containerId).catch(() => undefined)) {
            return;
        }

        const target = String(app.values.installedVersion ?? app.values.version ?? '');
        const packaged = await this._packagedVersion(String(app.values.image)).catch(() => undefined);
        if (!packaged || packaged !== target) {
            this._reconcileLog('warning', `Reconcile of "${app.name}": its container is gone, but the image on this host reads ${packaged ?? 'unreadable'} while ${target} is installed — not starting it. Redeploy or update through the UI.`);
            return;
        }
        const read = await this._readInstallation(app).catch(() => undefined);
        if (!read || this._installationChecksum(read.data, target) !== String(app.values.installationChecksum ?? '')) {
            this._reconcileLog('warning', `Reconcile of "${app.name}": its container is gone, but the image on this host no longer hashes to the recorded consent — not starting it. Review the update through the UI.`);
            return;
        }

        this._reconcileLog('info', `Reconciling "${app.name}": the container is gone — starting it from the installed image.`);
        const startedId = await this._runContainer(app);
        await this._writeService(this._getAppById(id), { containerId: startedId, containerStatus: 'running' });
        this._reconcileLog('success', `Reconciled "${app.name}": its container is back at ${target}.`);
    }


    /**
     * Which installed apps have a newer version waiting — one answer for the whole list.
     *
     * The external half is an in-memory compare; the managed half reads the image manifest as it
     * lies on this host (no pull — discovery is {@link checkAllForUpdates}' or the operator's
     * move). Cached briefly because the list polls, and a manifest read per app per poll adds
     * up. An app whose image cannot be read right now simply reports nothing.
     */
    public async getPendingUpdates(): Promise<{ updates: Array<{ appHid: string; version: string }>; checkedAt: number }> {
        const CACHE_TTL_MS = 60_000;
        if (this._pendingUpdatesCache && Date.now() - this._pendingUpdatesCache.at < CACHE_TTL_MS) {
            return { updates: this._pendingUpdatesCache.updates, checkedAt: this._pendingUpdatesCache.at };
        }

        const generation = this._pendingUpdatesGeneration;
        const updates: Array<{ appHid: string; version: string }> = [];
        for (const app of [...this._apps]) {
            if (!app.values.installed) {
                continue;
            }
            try {
                const pending = await this.getPendingUpdate(app._hid.toString());
                if (pending) {
                    updates.push({ appHid: app._hid.toString(), version: pending.version });
                }
            } catch {
                // unreadable right now — the badge simply stays off for this one
            }
        }

        // Cache only when nothing invalidated while this was computing: a slow recompute that
        // started before an update finished must not re-cache the pre-change answer over it.
        if (generation === this._pendingUpdatesGeneration) {
            this._pendingUpdatesCache = { at: Date.now(), updates };
        }
        return { updates, checkedAt: Date.now() };
    }


    /**
     * The discovery sweep: pull every installed managed app's image, then refresh the pending
     * answer. Per-app failures are logged and never take the sweep down — a registry being
     * unreachable is a fact to note, not a reason to stop asking about the others.
     */
    public async checkAllForUpdates(): Promise<void> {
        for (const app of [...this._apps]) {
            if (!app.values.managed || !app.values.installed || !app.values.image) {
                continue;
            }
            // Never move the tag under a running install or update: the candidate and the swap
            // re-resolve it at container-run time, and a sweep landing inside that window would
            // boot bytes nobody reviewed — or fail the update late with half of it applied.
            if (this._activeRuns.has(app._hid.toString())) {
                continue;
            }
            try {
                await this._runtime.pull(String(app.values.image));
            } catch (e) {
                consoleWarn(`Update check: pulling ${app.values.image} failed — ${e instanceof Error ? e.message : String(e)}`);
            }
        }

        this._invalidatePendingUpdates();
        await this.getPendingUpdates();

        // The reconcile's retry ride: whatever boot could not converge (registry down, daemon
        // still starting) gets another chance every sweep. In-sync apps cost three local
        // reads and no pull.
        await this.reconcileServices().catch(() => undefined);
    }

    /**
     * The fingerprint the consent gate compares: what the app would install, bound to the
     * version it would install it as.
     *
     * A plain digest on purpose. This is not a secret being protected against brute force — it is
     * an integrity check that the payload the operator reviewed is the payload being applied, so it
     * has to cover *all* of it. (bcrypt, which sat here before, truncates its input at 72 bytes and
     * therefore verified close to nothing of a real manifest.)
     */
    private _installationChecksum(configuration: IAppInstallation, version: string): string {
        return createHash('sha256')
            .update(JSON.stringify({ version, installation: configuration }))
            .digest('hex');
    }

    private _getAppById(id: string): App {
        const result = this._apps.find((appOfList) => appOfList._hid.toString() === id.toString());
        if (!result) {
            throw new AppError('badData', 'This app is not yet registered.');
        }
         return result;
    }

    /**
     * Find out what an app would install.
     *
     * Where that is read from follows from what the app *is*. The core manages the container of
     * a managed app, so it reads the image — before the container runs, which is what lets an
     * operator decide on the basis of the package rather than of something already executing. A
     * app the core does not manage can only be asked, so it is.
     *
     * `image` overrides what the record says, which is how an update is reviewed: the question is
     * what the *new* image would install, and the record still names the old one.
     */
    private async _readInstallation(app: App, image?: string): Promise<IInstallationRead> {
        const reference = image ?? (app.values.managed ? String(app.values.image ?? '') : '');

        return reference
            ? readFromImage(this._runtime, reference)
            : readFromEndpoint(String(app.host), Number(app.port));
    }

    /**
     * Returns all registered apps
     *
     * @return {*}  {Array<App>}
     * @memberof AppService
     */
    public getApps(args?: { limit?: number; skip?: number; sort?: IListSort; filter: Filter; }): IListResponse<App> {
        if (args) {
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            const query = new Query(filter.fields);
            // _values now holds primitive hid strings — mingo's `$eq`
            // matches directly, no JSON roundtrip needed.
            const docs = this._apps.map(e => e.values);
            const count = query.find(docs).count();

            const byHid = new Map<string, App>();
            for (const m of this._apps) byHid.set(m._hid.toString(), m);

            const sorted = query.find<IApp>(docs)
                .sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit)
                .all();

            const data: App[] = [];
            for (const raw of sorted) {
                if (!raw?._hid) continue;
                const m = byHid.get(String(raw._hid));
                if (m) data.push(m);
            }

            return { data, length: count };
        }

        return {
            data: this._apps,
            length: this._apps.length,
        };
    }

    /**
     * A newer version waiting to be installed.
     *
     * The comparison is what the *package* says against what the configuration is at. For a managed
     * app the package is the image on this host, read without running it — so the version is
     * known before the new code has executed, which is the difference between offering an operator a
     * decision and telling them what already happened. For an app the core does not run, the
     * package is whatever registered, and its version is what it reported.
     *
     * A version equal to the installed one is not an update. Pulling a moving tag is how an operator
     * *asks* whether there is one, and the common answer is "you already have this" — offering that
     * as an update would re-apply the configuration and write a version the migrations never ran for.
     *
     * Neither is a lower one: migrations only run forwards, so a downgrade offered as an "update"
     * would rewrite the configuration to an older shape while every migration in between stays
     * applied. When either version is outside semver there is no order to compare by, and plain
     * inequality is all that is left — for those apps an update is any different version.
     */
    public async getPendingUpdate(appHid: string): Promise<{ version: string } | undefined> {
        const app = this._getAppById(appHid);
        const installed = this._installedVersionOf(app);

        const available = app.values.managed && app.values.image
            ? await this._packagedVersion(String(app.values.image))
            : String(app.values.version ?? '');

        if (!available || !installed) {
            return undefined;
        }

        const newer = Semver.valid(available) && Semver.valid(installed)
            ? Semver.gt(available, installed)
            : available !== installed;

        return newer ? { version: available } : undefined;
    }


    /** Change an app's record and persist it, in memory and on disk. */
    private async _writeService(app: App, patch: Partial<IApp>): Promise<App> {
        const updated = app.schema.build({ ...app.values, ...patch }, app.values);

        const index = this._apps.findIndex((entry) => entry._hid.toString() === app._hid.toString());
        if (index >= 0) {
            this._apps[index] = updated;
        }
        await ConfigurationDAO.getInstance().set(updated.values);
        return updated;
    }


    /** What the image on this host says its version is, or nothing if it cannot be read. */
    private async _packagedVersion(image: string): Promise<string> {
        return await readManifestFromImage(this._runtime, image)
            .then((manifest) => manifest.version)
            .catch(() => '');
    }


    /**
     * Fetch the image again and report whether it brings a newer version.
     *
     * This is the "check for updates" button, and it is now the whole of it: pull, then read the
     * manifest of what arrived. Nothing is started, so asking the question costs the operator
     * nothing and commits them to nothing — which is what it should have cost all along.
     *
     * An explicit `image` moves the app to a different reference (another tag, another
     * registry). That is a decision about what this app *should* be, so it is recorded straight
     * away; the container keeps running what it runs until the update is actually performed.
     */
    public async checkForUpdate(appHid: string, image?: string): Promise<{ version: string } | undefined> {
        const app = this._getAppById(appHid);
        if (!app.values.managed) {
            throw new AppError('badData', 'Only an app whose container the core runs can be updated this way.');
        }

        const reference = image ?? String(app.values.image ?? '');
        if (!reference) {
            throw new AppError('badData', 'The app has no image reference to update from.');
        }

        await this._runtime.pull(reference);

        // A new reference is recorded only once what arrived has proven to be THIS app: the
        // manifest must name the same identity. Recording first meant one typo'd tag re-pointed
        // the record at a stranger — or at nothing — with the update flow chasing it from then on.
        if (image && image !== String(app.values.image ?? '')) {
            const manifest = await readManifestFromImage(this._runtime, image);
            if (String(manifest.hid) !== app._hid.toString()) {
                throw new AppError(
                    'badData',
                    `${image} is a different app ("${manifest.label}") — the record keeps pointing at its current image.`,
                );
            }
            await this._writeService(app, { image });
        }

        // The pull may have brought a new manifest — the list's aggregate answer is stale now.
        this._invalidatePendingUpdates();

        return this.getPendingUpdate(appHid);
    }


    /**
     * The version this app's configuration is at.
     *
     * `installedVersion` records it, but it is only written by an install or update that ran since
     * the field existed — an app installed before then has none. The version the record carries
     * is then the best evidence there is: it is what registered, and its configuration is what was
     * applied. Guessing wrong here is not cosmetic; it is the lower bound of the migration range,
     * and an empty one means every migration up to the new version is skipped without a trace.
     */
    private _installedVersionOf(app: App): string {
        return String(app.values.installedVersion ?? app.values.version ?? '');
    }


    /**
     * Where to mount an app's config folder inside its container.
     *
     * The app names it — in its manifest, resolved against the directory it works in — and the
     * core wrote that down when it read the package. So this is not a guess: get it wrong and the
     * mount lands beside the folder the app actually reads, its credentials go into the
     * container's writable layer, and they are gone with the next update.
     *
     * Falling back to the working directory covers an app added before the record carried the
     * path. A configured value wins over both, for an image that keeps its configuration somewhere
     * other than where it works.
     */
    private async _configMountPath(app: App): Promise<string> {
        const configured = getContainerRuntimeConfig().configMountPath;
        if (configured) {
            return configured;
        }

        const declared = String(app.values.configurationPath ?? '');
        if (declared) {
            return declared;
        }

        // Posix explicitly: the path is inside a linux container, whatever the host runs on.
        const workingDirectory = await this._runtime.workingDirectory(String(app.values.image ?? ''));
        return Path.posix.join(workingDirectory || '/', DEFAULT_CONFIGURATION_PATH);
    }




    /**
     * An app reporting in, on every start.
     *
     * This endpoint takes no authentication — it cannot, since an app that has never been
     * installed has no credentials to present. So what it is allowed to do has to be small, and it
     * has become smaller: it no longer creates an app the core manages. Those the core knows
     * before they run, having read their image and written their record itself; a registration only
     * tells it the two things it cannot know without the process running — which version came up,
     * and which tasks and workflow nodes that process offers.
     *
     * For an app the core does *not* run there is nothing else to go on, so an unknown one is
     * still created here, and a known one refreshed. Even then only what an app owns is taken
     * over: what the operator decided — `installed`, the consent checksums, the version the
     * configuration is at — is never the app's to claim.
     */
    public async registerApp(appConfiguration: IApp) {
        // The name ends up as a file name under configurations/system/apps, and this
        // endpoint takes no authentication — a name that could steer that path is refused outright.
        // Deliberately not the full manifest pattern: external apps predate it and re-register
        // with names it would refuse. What must never pass is a path.
        const name = String(appConfiguration.name ?? '');
        if (!name.trim() || /[/\\]|\.\./.test(name) || name.startsWith('.') || name.length > 64) {
            throw new AppError('badData', `"${name}" cannot be an app name.`);
        }

        const schema = new AppSchema();
        schema.forbidField("installed");
        schema.forbidField("installationChecksum");
        // What the configuration is at is the core's bookkeeping, never the app's claim.
        schema.forbidField("installedVersion");
        // The whole managed identity is the core's too: it wrote these fields after reading the
        // image itself. A registration claiming any of them is fabricating a record that looks
        // core-provisioned — with a containerId the operator's start/stop would then steer.
        schema.forbidField("managed");
        schema.forbidField("image");
        schema.forbidField("pullSource");
        schema.forbidField("configurationPath");
        schema.forbidField("containerId");
        schema.forbidField("containerStatus");
        schema.forbidField("alias");
        schema.forbidField("updateChecksum");
        schema.forbidField("icon");

        const newApp = schema.build(appConfiguration);

        const existingAppArrayIndex = this._apps.findIndex(
            (app) =>
                app.name === appConfiguration.name && app.bundle.toString() === appConfiguration.bundle,
        ); // name property has to be unique

        if (existingAppArrayIndex < 0) {
            // A fresh registration may not claim the identity of an app the core already knows:
            // matching is by name+bundle, so a second record under an existing hid would shadow it
            // in every list and block the legitimate add of the managed app it belongs to.
            const claimedHid = newApp._hid.toString();
            if (this._apps.some((app) => app._hid.toString() === claimedHid)) {
                throw new AppError('badData', `An app with the id ${claimedHid} already exists.`);
            }

            this._apps.push(newApp);
            await ConfigurationDAO.getInstance().set(newApp.values);
            return newApp;
        }

        const existing = this._apps[existingAppArrayIndex];

        // The app registered again — a restart, or the new container after an update. A managed
        // one may say less: the core gave it its address and pulled its image, so a registration
        // claiming otherwise is either wrong or someone else's.
        const owned = existing.values.managed ? MANAGED_REGISTRATION_FIELDS : REGISTRATION_OWNED_FIELDS;
        const refreshed: IApp = { ...existing.values };

        // An app installed before `installedVersion` existed re-registers with new code: the
        // record's current version is the last evidence of what the configuration is at. Stamp it
        // before the registration overwrites it — otherwise the migration range's lower bound
        // collapses to the new version and every migration is skipped without a trace.
        if (existing.values.installed && !existing.values.installedVersion
            && appConfiguration.version !== undefined
            && String(appConfiguration.version) !== String(existing.values.version ?? '')) {
            refreshed.installedVersion = String(existing.values.version ?? '');
        }

        for (const field of owned) {
            const value = appConfiguration[field];
            if (value !== undefined) {
                // The field union has differing value types, which narrows the assignment target to
                // `never`; the key is from a literal list, so writing through an index is safe.
                (refreshed as Record<string, unknown>)[field] = value;
            }
        }

        const updatedApp = new AppSchema().build(refreshed, existing.values);
        this._apps[existingAppArrayIndex] = updatedApp;
        await ConfigurationDAO.getInstance().set(updatedApp.values);
        // When this registration ARRIVED — the candidate gate only trusts reports newer than the
        // candidate's start, not a version a deployed record already carried.
        this._registrationTimes.set(updatedApp._hid.toString(), Date.now());

        // The registration is the moment the new truth about an app's endpoints arrives — the
        // node palette follows it here, adding what the new code offers and dropping what it no
        // longer does, instead of waiting for the next install or restart.
        if (updatedApp.values.installed) {
            NodeTypeService.getInstance().registerAppNodeTypes();
        }

        return updatedApp;
    }

    /**
     * returns all information's of an installation process
     *
     * @param {string} id identification of an registered app
     * @return {*}  {App}
     * @memberof AppService
     */
    public async getInstallInfo(id: string) {
        const app = this._getAppById(id);

        const { data: result, releaseImages } = await this._readInstallation(app);

        // Arming is for an app that can still be installed. On an installed one the recorded
        // checksum IS the consent — drift repair verifies against it, and looking at the install
        // info must not quietly replace what the operator once agreed to with whatever the package
        // says today.
        if (!app.values.installed) {
            const newApp = app.values;
            newApp.installationChecksum = this._installationChecksum(result, String(app.values.version ?? ''));

            await setConfiguration<IApp, AppSchema, App>(
                newApp,
                new AppSchema(),
                this._apps,
                ms => ms.name === newApp.name && ms.bundle.toString() === newApp.bundle.toString(),
            );

            const changedApp = app.schema.build(newApp, app.values);
            await ConfigurationDAO.getInstance().set(changedApp.values);
        }

        // The raw notes stay out of the review: an app ships its whole history, and what is worth
        // reading here is what this one version says about itself. Built after the checksum, which
        // must keep hashing what the app actually answered.
        const { releases, ...manifest } = result;
        const releaseNotes = selectReleases(releases, { to: String(app.values.version ?? '') });
        return {
            ...manifest,
            releaseNotes,
            releaseImages: this._releaseImagesFor(releaseNotes, releaseImages),
            // A fresh installation applies no migration — the shipped configuration already is the
            // target state — and the review says what *will happen*, not what the package carries.
            migrations: [],
            changes: await appConfigurationChanges(result.configurations ?? []),
        };
    }


    /** Of everything the package delivers, the images the notes being shown actually reference. */
    private _releaseImagesFor(releaseNotes: Array<{ body: string }>, delivered: Array<IAppReleaseImage> | undefined): Array<IAppReleaseImage> {
        const wanted = new Set(releaseNotes.flatMap((release) => releaseImageRefsOf(release.body)));
        return (delivered ?? []).filter((image) => wanted.has(image.path));
    }

    /**
     * What a pending update would apply, and arming the consent for it.
     *
     * Describes the new package, not the running app — describing what is already installed
     * would defeat the purpose. The checksum lands in `updateChecksum`, kept apart from the
     * installation's: that one records consent already given, and looking at an update and walking
     * away must not overwrite it.
     */
    public async getUpdateInfo(id: string) {
        const app = this._getAppById(id);
        const pending = await this.getPendingUpdate(id);
        if (!pending) {
            throw new AppError('badData', 'There is no newer version of this app to install.');
        }

        const { data: result, releaseImages } = await this._readInstallation(app);

        const newApp = app.values;
        newApp.updateChecksum = this._installationChecksum(result, pending.version);

        await setConfiguration<IApp, AppSchema, App>(
            newApp,
            new AppSchema(),
            this._apps,
            ms => ms.name === newApp.name && ms.bundle.toString() === newApp.bundle.toString(),
        );

        const changedApp = app.schema.build(newApp, app.values);
        await ConfigurationDAO.getInstance().set(changedApp.values);

        // The same lower bound the apply uses — _installedVersionOf, not the raw field. Reading the
        // raw field here made the review claim fresh-install semantics for a legacy app while
        // the apply ran every intermediate migration: the operator approved less than executed.
        const installedVersion = this._installedVersionOf(app) || undefined;
        const { releases, ...manifest } = result;
        const releaseNotes = selectReleases(releases, { from: installedVersion, to: pending.version });
        return {
            ...manifest,
            releaseNotes,
            releaseImages: this._releaseImagesFor(releaseNotes, releaseImages),
            // The migrations this step will actually run — the same selection the apply makes. A
            // app ships its whole history, and listing all of it made a one-migration update
            // read like a replay of everything since 1.0.
            migrations: selectMigrations(
                (result.migrations ?? []).filter((migration) => Boolean(Semver.valid(migration.version))),
                { from: installedVersion, to: pending.version },
            ),
            version: pending.version,
            installedVersion,
            // The point of an update review: most of what a package delivers is already installed,
            // and without this the operator cannot tell a two-object change from a rewrite.
            changes: await appConfigurationChanges(result.configurations ?? []),
        };
    }


    /**
     * Apply a pending update.
     *
     * The same ground an installation covers, with two differences. The migrations of every version
     * between what is installed and what is being installed run, in order — an app ships its
     * whole update path, and a jump across three versions applies all three. And it ends by
     * replacing the running container, which an installation has no equivalent for.
     *
     * Deliberately no rollback. Migrations only run forwards, and putting the old container back on
     * a migrated configuration can be worse than being down — the old image is not kept. What that
     * makes the only way back is the backup, which is why the review says so before this is called.
     */
    public async updateApp(id: string) {
        return this._exclusively(id, () => this._performUpdate(id));
    }

    private async _performUpdate(id: string, reconcile?: { fromVersion?: string }) {
        const app = this._getAppById(id);

        if (!app.values.installed) {
            throw new AppError('badData', 'The app is not installed — install it instead of updating it.');
        }

        // Two consents, one flow. A reviewed update runs under the freshly armed updateChecksum
        // towards the pending version. A reconcile runs under the consent that TRAVELLED with the
        // deployed record, towards the version that record prescribes — nothing was reviewed here,
        // the deploy is the review.
        let pending: { version: string };
        if (reconcile) {
            const target = String(app.values.installedVersion ?? app.values.version ?? '');
            if (!target) {
                throw new AppError('badData', 'The record names no version to reconcile to.');
            }
            if (!app.values.installationChecksum) {
                throw new AppError('noPreinstallCheck', 'The record carries no consent to reconcile under.');
            }
            pending = { version: target };
        } else {
            if (!app.values.updateChecksum) {
                throw new AppError('noPreinstallCheck', 'The update was not reviewed. Please fetch the update information first.');
            }
            const found = await this.getPendingUpdate(id);
            if (!found) {
                throw new AppError('badData', 'There is no newer version of this app to install.');
            }
            pending = found;
        }

        const { data: response, configurationPath, icon } = await this._readInstallation(app);
        const consent = reconcile ? app.values.installationChecksum : app.values.updateChecksum;
        if (this._installationChecksum(response, pending.version) !== String(consent)) {
            throw new AppError('invalidChecksum', reconcile
                ? 'The image does not hash to the consent the deployed record carries — review and update through the UI instead.'
                : 'The update changed since it was reviewed. Please review it again.');
        }

        // A version is allowed to move the folder it keeps its configuration in, so the record
        // follows it — before the container is replaced, which is what reads it. Persisted through
        // the list rather than onto this local instance: the candidate's registration replaces the
        // array entry, and a mutation on a detached instance would be silently lost.
        if (configurationPath && configurationPath !== String(app.values.configurationPath ?? '')) {
            await this._writeService(app, { configurationPath });
        }

        const appHid = app._hid.toString();
        // The migration lower bound: what was completed BEFORE this run. A reconcile cannot read
        // it off the record — the deployed installedVersion already states the target — so it
        // brings the environment-local marker instead.
        const installedVersion = reconcile ? reconcile.fromVersion : this._installedVersionOf(app);
        const updateRun = AppInstallDocumentService.getInstance();
        updateRun.start(appHid, app.name, UPDATE_STEPS);

        const fail = (step: string, error: unknown): never => {
            const message = error instanceof Error ? error.message : String(error);
            updateRun.setStep(appHid, step, 'failed', message);
            updateRun.finish(appHid, 'failed', message);
            throw error;
        };

        const serviceUserEmail = `${String(app.name)}@herp.app`;

        updateRun.setStep(appHid, 'validation', 'running');
        try {
            await validateAppConfigurations(response.configurations);
            // With the delivery: migration targets must exist today or arrive in this very
            // package, or the migrations-before-configuration order would wedge at apply time.
            await validateAppMigrations(response.migrations, response.configurations);

            // Everything that has to be true before the first write belongs here. The app's own
            // user is one of those things: the permissions step cannot refresh a role that has no
            // user, and it runs after the configuration and the migrations — so an app whose user
            // was lost would otherwise fail an update it had already half applied.
            if (!await UserService.getInstance().hasUserWithEmail(serviceUserEmail)) {
                throw new AppError(
                    'badData',
                    `The app user ${serviceUserEmail} does not exist. The app is recorded as installed, `
                    + `but the user its permissions hang on is gone — it has to be reinstalled before it can be updated.`,
                );
            }

            updateRun.setStep(appHid, 'validation', 'done');
        } catch (error) {
            fail('validation', error);
        }

        // Migrations first, configuration second — the order is the correctness. The migrations
        // are the history that brings the old installation forward: a rename still finds the old
        // shape it renames. The configuration then ensures the final state, which after the
        // migrations is mostly a no-op. The other way round, the ensured target state made every
        // rename fail over its own destination and silently lost the data move with it.
        updateRun.setStep(appHid, 'migrations', 'running');
        try {
            await applyAppMigrations(
                app.name,
                response.migrations,
                { from: installedVersion, to: pending.version },
                (event) => updateRun.operation(appHid, event),
            );
            updateRun.setStep(appHid, 'migrations', 'done');
        } catch (error) {
            fail('migrations', error);
        }

        updateRun.setStep(appHid, 'configuration', 'running');
        try {
            await applyAppConfigurations(
                app.name,
                response.configurations,
                (event) => updateRun.operation(appHid, event),
            );
            updateRun.setStep(appHid, 'configuration', 'done');
        } catch (error) {
            fail('configuration', error);
        }

        updateRun.setStep(appHid, 'permissions', 'running');
        try {
            const changed = await UserService.getInstance().setAppRolePermissions(
                serviceUserEmail,
                response.permissions ?? [],
            );
            updateRun.log(appHid, changed ? 'App permissions updated.' : 'App permissions unchanged.');
            updateRun.setStep(appHid, 'permissions', 'done');
        } catch (error) {
            fail('permissions', error);
        }

        // The first moment the new code runs at all — and it runs as a candidate: a second
        // container under a temporary name, next to the old one, which keeps serving. Nothing is
        // replaced until the candidate has come up and *reported itself* — a broken image that
        // starts but never registers fails the update here, with the old container untouched, the
        // version fields unwritten, and the update still pending and retryable. This is the gate
        // "no rollback" leans on: the only way forward must be proven before the way back is gone.
        let containerId = String(app.values.containerId ?? '');
        if (app.values.managed) {
            updateRun.setStep(appHid, 'candidate', 'running');
            let candidateId = '';
            try {
                const gateSince = Date.now();
                candidateId = await this._runCandidate(this._getAppById(id));
                updateRun.log(appHid, `Candidate container started — waiting for version ${pending.version} to report itself.`);
                const reported = await this._awaitVersionReport(appHid, pending.version, gateSince);
                await this._runtime.remove(candidateId).catch(() => undefined);
                if (!reported) {
                    throw new AppError(
                        'badData',
                        `The new version started but never reported itself. The running app was left untouched `
                        + `and the update stays pending — check the new image's logs and apply the update again.`,
                    );
                }
                updateRun.setStep(appHid, 'candidate', 'done');
            } catch (error) {
                if (candidateId) {
                    await this._runtime.remove(candidateId).catch(() => undefined);
                }
                fail('candidate', error);
            }

            updateRun.setStep(appHid, 'swap', 'running');
            try {
                // Re-resolved: the candidate's registration replaced the in-memory record, and the
                // instance this method started with no longer is the one in the list.
                containerId = await this._runContainer(this._getAppById(id));
                updateRun.setStep(appHid, 'swap', 'done');
            } catch (error) {
                // The old container is already gone here. A dead id on the record would make every
                // later start/stop/state call fail over a container that does not exist — record
                // the loss honestly instead. The proven candidate makes this window narrow.
                await this._writeService(this._getAppById(id), { containerId: '', containerStatus: 'removed' })
                    .catch(() => undefined);
                fail('swap', error);
            }
        } else {
            // Nothing of an external app's process is the core's to replace; the pending
            // version exists because the new code already registered.
            updateRun.setStep(appHid, 'candidate', 'done');
            updateRun.setStep(appHid, 'swap', 'done');
            updateRun.log(appHid, 'External app — no container to replace.');
        }

        // A new face travels with a new version, and a version that ships none takes the old one
        // with it. Best-effort on purpose: an otherwise-done update must not fail over its icon,
        // so a storage error only logs and keeps the recorded state.
        let updatedIconHid: string | undefined;
        let clearIcon = false;
        const recordedIconHid = String(app.values.icon ?? '') || undefined;
        if (icon) {
            try {
                const serviceUser = await UserService.getInstance().getUserByEmail(serviceUserEmail);
                updatedIconHid = await this._storeServiceIcon(icon, serviceUser._hid.toString(), recordedIconHid);
                await this._syncAppUserAvatar(serviceUserEmail, updatedIconHid);
            } catch (e) {
                consoleWarn(`Updating the icon of "${app.name}" failed — keeping the recorded one: ${e instanceof Error ? e.message : String(e)}`);
            }
        } else if (recordedIconHid) {
            // The asset was the install's own creation, so it goes with the reference — asset
            // records have no garbage collection that would pick it up later. The reference is
            // cleared only once the disposal actually happened: cleared-but-not-deleted would be
            // an orphan no later run could ever reach again.
            try {
                await this._syncAppUserAvatar(serviceUserEmail, undefined);
                await this._discardIconAsset(recordedIconHid);
                clearIcon = true;
            } catch (e) {
                consoleWarn(`Removing the icon of "${app.name}" failed: ${e instanceof Error ? e.message : String(e)}`);
            }
        }

        // Only now is the new version installed: everything that can fail has run. Built from the
        // *current* record, not the one this method started with — the candidate's registration
        // refreshed version and endpoints, and persisting a stale copy would throw that away.
        const current = this._getAppById(id);
        const updated = current.values;
        updated.version = pending.version;
        updated.installedVersion = pending.version;
        if (!reconcile) {
            // Consent given for the update is consent recorded for the installation. A reconcile
            // ran UNDER the recorded installation consent — moving an (empty) updateChecksum over
            // it would blank the very consent it verified against.
            updated.installationChecksum = String(updated.updateChecksum ?? '');
            updated.updateChecksum = undefined;
        }
        updated.containerId = containerId;
        if (updatedIconHid) {
            updated.icon = updatedIconHid;
        } else if (clearIcon) {
            updated.icon = undefined;
        }

        const changedApp = current.schema.build(updated, current.values);
        const index = this._apps.findIndex((entry) => entry._hid.toString() === appHid);
        if (index >= 0) {
            this._apps[index] = changedApp;
        }
        await ConfigurationDAO.getInstance().set(changedApp.values);
        this._invalidatePendingUpdates();
        await this._recordLocalServiceVersion(current.values.name, pending.version);

        updateRun.setStep(appHid, 'nodeTypes', 'running');
        NodeTypeService.getInstance().registerAppNodeTypes();
        updateRun.setStep(appHid, 'nodeTypes', 'done');

        updateRun.finish(appHid, 'done');

        return { updated: true, version: pending.version };
    }


    /**
     * Run the app's container, replacing whatever ran before.
     *
     * The one place a managed app's container is created, so an install and an update reach it
     * by the same road: the configuration is applied, the credentials are on disk, and then the code
     * is allowed to run. The old container is removed first because it holds the alias and, in dev,
     * the published port.
     *
     * @returns the container id the app runs under afterwards
     */
    private async _runContainer(app: App): Promise<string> {
        const runtimeConfig = getContainerRuntimeConfig();
        const hostReachable = ContainerRuntimeService.getInstance().hostReachable;
        const image = String(app.values.image ?? '');
        const alias = this._serviceAlias(app);
        const port = Number(app.values.port ?? 6100);

        if (app.values.containerId) {
            await this._runtime.remove(String(app.values.containerId)).catch(() => undefined);
        }
        // Also by name: the id on the record and the container holding the alias can drift apart —
        // a swallowed remove failure, a hand-created container, a cleared id after a failed swap.
        // Whatever holds the name has to go, or the run below dies on a name conflict forever.
        await this._runtime.remove(alias).catch(() => undefined);

        const configDir = appConfigDirectory(alias);
        await mkdir(configDir, { recursive: true });

        const info = await this._runtime.run({
            image,
            name: alias,
            network: runtimeConfig.network,
            env: this._containerEnvironment(alias, hostReachable),
            ports: this._portsToPublish(app, hostReachable, port),
            configMount: { hostPath: configDir, containerPath: await this._configMountPath(app) },
        });

        return info.containerId;
    }


    /**
     * What this container publishes on the host: what the operator opened, plus dev's own port.
     *
     * Two unrelated reasons to publish meet here. The operator's mapping is the app's own ingress —
     * something outside herp has to reach it, and an operator agreed to exactly these ports on
     * exactly these interfaces. The dev port is the core's: an api running off the docker network
     * reaches a managed app only through the host, so its api port is published for that alone. The
     * mapping wins if it happens to name the same container port, because it carries a bind address
     * and the dev fallback does not.
     */
    private _portsToPublish(app: App, hostReachable: boolean, apiPort: number): ContainerSpec['ports'] {
        const published = (app.values.publishedPorts ?? []).map((entry) => ({
            container: Number(entry.container),
            host: Number(entry.host),
            ...(entry.bindAddress ? { bindAddress: String(entry.bindAddress) } : {}),
            ...(entry.protocol ? { protocol: entry.protocol } : {}),
        }));

        if (hostReachable && !published.some((entry) => entry.container === apiPort)) {
            published.push({ container: apiPort, host: apiPort });
        }

        return published.length ? published : undefined;
    }


    /**
     * Run the new version as a candidate: same image, same config mount, a temporary name.
     *
     * The candidate proves the one thing the update must know before the old container goes: that
     * the new version comes up and reports itself. It publishes no port on purpose — the old
     * container still holds it — and its temporary name keeps it out of the alias; the api it has
     * to reach, it reaches outbound, which is the same road the real container takes.
     */
    private async _runCandidate(app: App): Promise<string> {
        const runtimeConfig = getContainerRuntimeConfig();
        const hostReachable = ContainerRuntimeService.getInstance().hostReachable;
        const alias = this._serviceAlias(app);
        const candidateName = `${alias}-next`;

        // A candidate a previous failed attempt left behind still holds the name.
        await this._runtime.remove(candidateName).catch(() => undefined);

        const configDir = appConfigDirectory(alias);
        await mkdir(configDir, { recursive: true });

        const info = await this._runtime.run({
            image: String(app.values.image ?? ''),
            name: candidateName,
            network: runtimeConfig.network,
            env: this._containerEnvironment(alias, hostReachable),
            configMount: { hostPath: configDir, containerPath: await this._configMountPath(app) },
        });
        return info.containerId;
    }


    /**
     * Wait for an app to report the given version through its registration.
     *
     * The registration is the strongest signal there is: it proves the process booted, read its
     * configuration and reached the api — everything a health probe would show, plus the version
     * that actually came up. Nothing here asks the container; the answer arrives on the register
     * endpoint and lands in the record, which is what this polls.
     */
    private async _awaitVersionReport(appHid: string, version: string, since: number): Promise<boolean> {
        const timeout = Number(getContainerRuntimeConfig().updateConfirmTimeoutMs ?? 90_000);
        const interval = Math.max(250, Math.min(2_000, Math.floor(timeout / 30)));
        const deadline = Date.now() + timeout;

        // A report only counts when it ARRIVED after the candidate started: a yml-deployed record
        // already carries the target as its version, and trusting the field alone would pass the
        // gate before the candidate ever booted — swapping in an image that never proved itself.
        const reported = (): boolean => {
            const current = this.getAppById(appHid);
            return String(current?.values.version ?? '') === version
                && (this._registrationTimes.get(appHid) ?? 0) > since;
        };

        while (Date.now() < deadline) {
            if (reported()) {
                return true;
            }
            await new Promise((resolve) => setTimeout(resolve, interval));
        }

        // One last look after the deadline: a report that raced the final sleep is a boot that
        // succeeded, and calling it a timeout would leave the record claiming a version nothing
        // runs — the worse mistake of the two.
        return reported();
    }


    /**
     * Store a delivered icon as an Image asset, reusing the record the app already has.
     *
     * The blob store is content-addressed, so identical bytes always land on the same key — and a
     * recorded asset already carrying that key IS this icon, whatever the update delivered it as.
     * New bytes replace the blob ON that record instead of minting a second one: the hid stays
     * stable, so the app record and the user avatar keep pointing at the current face — and
     * nothing orphans, because asset records have no garbage collection to fall to.
     */
    private async _storeServiceIcon(icon: IAppIcon, creatorId: string, existingIconHid?: string): Promise<string> {
        const assetType = AssetTypeService.getInstance().getAssetTypeById(IMAGE_ASSET_TYPE);
        if (!assetType) {
            throw new AppError('badData', 'The system Image asset type is not available — the icon cannot be stored.');
        }

        const blob = await AssetService.getInstance().storeBlob(
            assetType,
            icon.filename,
            icon.mimeType,
            Readable.from(Buffer.from(icon.content, 'base64')),
        );

        const schema = ContentService.getInstance().getContentSchemaByName("Bundle.60225c7f7b6d3248e45a5f00", "assets");

        if (existingIconHid) {
            // A reference that no longer resolves — or resolves to a soft-deleted record, which a
            // findById still returns — is simply gone: a fresh asset takes its place.
            const existing = await ContentService.getInstance().getByHerpId(new HerpId(existingIconHid)).catch(() => undefined);
            if (existing && existing.values.deleted !== true) {
                if ((existing.values.blob as { key?: string } | undefined)?.key === blob.key
                    && String(existing.values.filename ?? '') === icon.filename) {
                    return existingIconHid;
                }
                await ContentService.getInstance().update(existingIconHid, schema.build({
                    ...existing.values,
                    filename: icon.filename,
                    blob,
                    updatedBy: creatorId,
                    updatedAt: new Date(),
                }, existing.values));
                // The cached preview is keyed by the hid this replace deliberately keeps — without
                // this, every viewer keeps meeting the old face.
                await ThumbnailService.getInstance().remove(existingIconHid).catch(() => undefined);
                return existingIconHid;
            }
        }

        // Assets are tenant-scoped, and an app belongs to the instance: its icon lands in the
        // default tenant — the oldest one, the same resolution the request layer applies when a
        // request names none.
        const tenantSchema = ContentService.getInstance().getContentSchemaByName('system', 'tenants');
        const tenants = await MongoAdapter.getInstance().findDocuments('system__tenants', tenantSchema, { sort: { createdAt: 1 }, limit: 1 });
        const tenant = tenants?.[0]?._hid?.toString();

        const asset = await ContentService.getInstance().create(schema.build({
            assetType: IMAGE_ASSET_TYPE,
            filename: icon.filename,
            blob,
            ...(tenant ? { tenant } : {}),
            createdBy: creatorId,
            updatedBy: creatorId,
            createdAt: new Date(),
            updatedAt: new Date(),
        }));
        return asset._hid.toString();
    }


    /**
     * Dispose of an icon asset the app stops referencing: the record and its cached
     * thumbnail — nothing else would ever collect either. A failing record delete propagates so
     * the caller can keep the reference for a retry; the thumbnail is best-effort.
     */
    private async _discardIconAsset(iconAssetHid: string): Promise<void> {
        await ContentService.getInstance().deleteByNameAndId('system', 'assets', iconAssetHid);
        await ThumbnailService.getInstance().remove(iconAssetHid).catch(() => undefined);
    }


    /**
     * Point the app user's avatar at the icon asset — or away from a removed one.
     *
     * The user is the app's face wherever people meet it (comments, createdBy chips, audit
     * trails), and it has to show what the apps list shows. Only a real change is written.
     */
    private async _syncAppUserAvatar(serviceUserEmail: string, iconAssetHid: string | undefined): Promise<void> {
        const user = await UserService.getInstance().getUserByEmail(serviceUserEmail);
        if ((String(user.values.avatar ?? '') || undefined) === iconAssetHid) {
            return;
        }
        const schema = ContentService.getInstance().getContentSchemaByName('system', 'users');
        await ContentService.getInstance().update(user._hid.toString(), schema.build({
            ...user.values,
            // null, not undefined: undefined means "unchanged" to an update build — null resets.
            avatar: iconAssetHid ?? null,
            updatedAt: new Date(),
        }, user.values));
    }


    /**
     * The one name a managed app's container lives under.
     *
     * Assigned at add time and persisted as `alias`; the container name, its network alias
     * (`HERP_APP_HOST`), the recorded host and the config folder on this host all have to be
     * this same value — the record's host is what the core calls, and docker's DNS resolves the
     * container *name*. Using the manifest's name for some of them, as the code once did, left a
     * app unreachable whenever the two differed. Falling back to the name covers records from
     * before the field existed, whose containers ran under the name.
     */
    private _serviceAlias(app: App): string {
        return String(app.values.alias ?? app.name);
    }


    /**
     * What a managed container is told about where it is.
     *
     * `HERP_APP_HOST` is the address *others* reach it at, which it self-registers instead of
     * having a host entered by hand. Where the api is, it only has to be told when the api is not on
     * the same network: a host-run api is reached through the docker host, while on a shared network
     * the app's own configuration already points at it.
     */
    private _containerEnvironment(alias: string, hostReachable: boolean): Record<string, string> {
        return hostReachable
            ? {
                HERP_APP_HOST: 'localhost',
                HERP_API_HOST: 'http://host.docker.internal',
                HERP_API_PORT: String(getServerConfigs()?.port ?? 5050),
            }
            : { HERP_APP_HOST: alias };
    }


    /**
     * installs a registered app
     *
     * @param {string} id
     * @return {*}  {App}
     * @memberof AppService
     */
    public async installApp(id: string) {
        return this._exclusively(id, () => this._performInstall(id));
    }

    /** Whether any app install/update/uninstall is in flight — the core's own update refuses
     *  to start under one, and this is the other direction's guard. */
    public hasActiveRuns(): boolean {
        return this._activeRuns.size > 0;
    }

    /** Run one install/update per app at a time; a concurrent second request is refused. */
    private async _exclusively<T>(id: string, run: () => Promise<T>): Promise<T> {
        const appHid = this._getAppById(id)._hid.toString();
        if (this._activeRuns.has(appHid)) {
            throw new AppError('badData', 'An installation or update of this app is already running.');
        }
        // The api is about to be replaced — an app run started now would die with it, half
        // applied. The core update checks the same thing in the other direction.
        if (CoreUpdateService.getInstance().isUpdateRunning()) {
            throw new AppError('badData', 'A core update is running — app installations and updates wait until the core is back.');
        }
        this._activeRuns.add(appHid);
        try {
            return await run();
        } finally {
            this._activeRuns.delete(appHid);
        }
    }

    private async _performInstall(id: string, reconcile?: boolean) {
        const app = this._getAppById(id);
        const { data: response, icon } = await this._readInstallation(app);

        if (!app.installationChecksum) {
            throw new AppError('noPreinstallCheck', 'The installation was not checked before. Please get install information first.');
        }

        // A reconcile converges a record that CLAIMS installed into an environment that is not —
        // the deployed yml said so, this host has none of it. Everything below is retry-idempotent
        // already; only this guard knows the difference.
        if (app.installed && !reconcile) {
            throw new AppError('alreadyInstalled', 'App already installed!');
        }

        // What this install is FOR. A fresh install targets what the package says it is; a
        // reconcile targets what the deployed record consented to — `version` is registration-
        // owned, and the surviving old container of a half-environment re-registers its own over
        // it, which must not be able to wedge the consent compare.
        const targetVersion = reconcile
            ? String(app.values.installedVersion ?? app.values.version ?? '')
            : String(app.values.version ?? '');

        // Check if installation configuration is still the same
        if (this._installationChecksum(response, targetVersion) !== String(app.installationChecksum)) {
            throw new AppError('invalidChecksum', 'The installation configuration is not the same transmitted via getInstallInfo');
        }

        // From here on the installation writes: everything above only rejects, and a rejected
        // request is answered directly rather than being worth watching. The live document starts
        // where changes start.
        const appHid = app._hid.toString();
        const installRun = AppInstallDocumentService.getInstance();
        installRun.start(appHid, app.name);

        // Hold the delivery to the same standard as a configuration created through the designer,
        // and check that everything it points at exists — both before the first write, so an app
        // that would only configure half a bundle never gets to start.
        installRun.setStep(appHid, 'validation', 'running');
        try {
            await validateAppConfigurations(response.configurations);
            // Even though a fresh install selects no migrations: the files travel with the package,
            // and an author must learn about a broken one at their own first install — not when a
            // customer's update reaches its version.
            await validateAppMigrations(response.migrations, response.configurations);
            installRun.setStep(appHid, 'validation', 'done');
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            installRun.setStep(appHid, 'validation', 'failed', message);
            installRun.finish(appHid, 'failed', message);
            throw error;
        }

        installRun.setStep(appHid, 'user', 'running');

        const appUserEmail: string = app.name + '@herp.app';
        const appApiSecret: string = Generator.generate({ length: 12, strict: true, numbers: true, symbols: false });
        let appUserPassword = '';
        let userId: HerpId;
        let apiKeyHid = '';
        let apiKeySecret = '';
        let iconAssetHid: string | undefined;

        try {
            // Three answers, three roads. None: create the user. Exactly one: a failed earlier
            // attempt left it behind (`installed` was never written, the user step had run) — keep
            // it, refresh its role, issue a fresh api key; the password stays unset, since what a
            // app works with is the api key pair and only that is handed over. Several: old
            // duplicates need cleaning up, and quietly creating another would bury that deeper.
            const existingUsers = await UserService.getInstance().countUsersWithEmail(appUserEmail);

            if (existingUsers > 1) {
                throw new AppError(
                    'badData',
                    `There are ${existingUsers} users with the address ${appUserEmail} — leftovers of earlier failed `
                    + `installations. Remove all but one (or all) of them, then install again.`,
                );
            }

            if (existingUsers === 1) {
                const existingUser = await UserService.getInstance().getUserByEmail(appUserEmail);

                // Only a *app* user is the install's to adopt. The email is derived from the
                // manifest's name — attacker-chosen — and a staff account under that address must
                // never have its role rewritten or an api key minted in its name.
                const userTypes = existingUser.values.userType;
                if (!Array.isArray(userTypes) || !userTypes.includes('app')) {
                    throw new AppError(
                        'badData',
                        `${appUserEmail} belongs to a regular user, not to an app. The app cannot `
                        + `install under this name.`,
                    );
                }

                userId = existingUser._hid;
                await UserService.getInstance().setAppRolePermissions(appUserEmail, response.permissions ?? []);
                installRun.log(appHid, 'The app user already existed — kept, its role refreshed, a new api key issued.');

                // Best-effort like the update path: an icon is cosmetic and must not fail an
                // install. The leftover user's avatar doubles as the dedupe anchor — a failed
                // earlier run stored the asset but never reached the record write at the end.
                if (icon) {
                    try {
                        let anchor = String(app.values.icon ?? '') || undefined;
                        const avatarHid = String(existingUser.values.avatar ?? '') || undefined;
                        if (!anchor && avatarHid) {
                            // The avatar is an ordinary admin-editable field that can point at any
                            // library asset — only one the app user itself created is the
                            // failed run's leftover, and only that is the app's to rewrite.
                            const candidate = await ContentService.getInstance().getByHerpId(new HerpId(avatarHid)).catch(() => undefined);
                            if (candidate && String(candidate.values.createdBy ?? '') === userId.toString()) {
                                anchor = avatarHid;
                            }
                        }
                        iconAssetHid = await this._storeServiceIcon(icon, userId.toString(), anchor);
                        await this._syncAppUserAvatar(appUserEmail, iconAssetHid);
                    } catch (error) {
                        consoleWarn(`Storing the icon of "${app.name}" failed — installing without it: ${error instanceof Error ? error.message : String(error)}`);
                    }
                }
            } else {
                appUserPassword = Generator.generate({ length: 32, strict: true, numbers: true, symbols: true });
                userId = new HerpId('Content__system__users');

                // The asset first, the user second: the avatar reference has to exist when the
                // user is built, and the asset's creator can reference the minted id already.
                // Best-effort — an icon is cosmetic and must not fail an install.
                if (icon) {
                    try {
                        iconAssetHid = await this._storeServiceIcon(icon, userId.toString(), String(app.values.icon ?? '') || undefined);
                    } catch (error) {
                        consoleWarn(`Storing the icon of "${app.name}" failed — installing without it: ${error instanceof Error ? error.message : String(error)}`);
                    }
                }

                try {
                    await UserService.getInstance().createUser(
                        {
                            _hid: userId.toString(),
                            email: appUserEmail,
                            password: appUserPassword,
                            realName: app.name,
                            username: app.name,
                            language: 'en',
                            roles: [],
                            userType: ["app"],
                            // The app's face wherever users appear — the same asset the list
                            // and the manage page show.
                            ...(iconAssetHid ? { avatar: iconAssetHid } : {}),
                        },
                        {
                            creatorUserId: userId.toString(),
                            permissions: response.permissions ? response.permissions : [],
                        },
                    );
                } catch (error) {
                    // A FRESH asset dies with the user that never came to reference it — but a
                    // reinstall may have deduped onto the hid the record still carries from before
                    // the uninstall, and that one is not this attempt's to destroy.
                    if (iconAssetHid && iconAssetHid !== String(app.values.icon ?? '')) {
                        await this._discardIconAsset(iconAssetHid).catch(() => undefined);
                    }
                    throw new AppError('badData', `User could not be created: \n ${error}`);
                }
            }

            // Create an API Key for the app
            const schema = ContentService.getInstance().getContentSchemaByName("Bundle.60225c7f7b6d3248e45a5f00", "userApiKeys");

            const contentToCreate = schema.build({
                label: `${app.name} API Access`,
                secret: appApiSecret,
                createdBy: userId,
                updatedBy: userId,
                createdAt: new Date(),
                updatedAt: new Date(),
            });
            const apiKey = await ContentService.getInstance().create(contentToCreate);
            apiKeyHid = apiKey._hid.toString().replace("Content__system__userApiKeys.", "");
            apiKeySecret = String(apiKey.values.secret);

            installRun.setStep(appHid, 'user', 'done');
        } catch (error) {
            // The same failure protocol as every other step: a run that dies here must not leave
            // the live document spinning on 'user' forever.
            const message = error instanceof Error ? error.message : String(error);
            installRun.setStep(appHid, 'user', 'failed', message);
            installRun.finish(appHid, 'failed', message);
            throw error;
        }

        try {
            // the app's bundle configuration: raw config objects the core turns into ensure
            // operations itself, grouped per bundle (an app may deliver into shared bundles too)
            installRun.setStep(appHid, 'configuration', 'running');
            await applyAppConfigurations(
                app.name,
                response.configurations,
                (event) => installRun.operation(appHid, event),
            );
            installRun.setStep(appHid, 'configuration', 'done');

            // apply the app's shipped ensure migrations (merge into the versioned config folder,
            // tracked and idempotent) — for the structural changes state cannot express
            installRun.setStep(appHid, 'migrations', 'running');
            // A fresh installation applies no migration: the shipped configuration already is the
            // target state, and replaying the history that produced it would at best be redundant.
            await applyAppMigrations(
                app.name,
                response.migrations,
                { to: targetVersion },
                (event) => installRun.operation(appHid, event),
            );
            installRun.setStep(appHid, 'migrations', 'done');
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            installRun.finish(appHid, 'failed', message);
            throw error;
        }

        // Hand the app its credentials. A managed one is not running yet — on purpose — so they
        // are written into the folder its container will mount and it reads them on first boot. Any
        // other app is asked to take them, and is allowed not to.
        installRun.setStep(appHid, 'credentials', 'running');
        const responseToService = {
            installed: true,
            user: appUserEmail,
            password: appUserPassword,
            apiKey: apiKeyHid,
            apiSecret: apiKeySecret,
        };
        try {
            if (app.values.managed) {
                // The address goes in with them: a managed container calls the api over the internal
                // network, never the public address, so that traffic can be denied a route out.
                // Written under the alias — the same folder _runContainer mounts.
                const api = internalApiAddress();
                await writeAppCredentials(this._serviceAlias(app), { ...responseToService, host: api.host, port: api.port });
                installRun.log(appHid, api.configured
                    ? `The app will call the api at ${api.host}:${api.port}.`
                    : `The app will call the api at ${api.host}:${api.port} — this api's own container name.`
                        + ` Set containerRuntime.apiAddress if that is not how it is reachable from the app network.`);
            } else {
                await Axios.post(`http://${app.host}:${app.port}/install`, responseToService);
            }
            installRun.setStep(appHid, 'credentials', 'done');
        } catch (error) {
            if (app.values.managed) {
                // Written by the core, so a failure here is the core's — and the container about to
                // start would come up with no way to authenticate.
                const message = error instanceof Error ? error.message : String(error);
                installRun.setStep(appHid, 'credentials', 'failed', message);
                installRun.finish(appHid, 'failed', message);
                throw error;
            }
            // An app without an /install endpoint is fine — it simply gets none.
            installRun.setStep(appHid, 'credentials', 'done');
            installRun.log(appHid, 'The app does not accept credentials — it has no /install endpoint.');
        }

        // The first time this app's code runs, and only now: its configuration is applied and
        // its credentials are in place.
        if (app.values.managed) {
            installRun.setStep(appHid, 'container', 'running');
            try {
                app.values.containerId = await this._runContainer(app);
                app.values.containerStatus = 'running';
                installRun.setStep(appHid, 'container', 'done');
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                installRun.setStep(appHid, 'container', 'failed', message);
                installRun.finish(appHid, 'failed', message);
                throw error;
            }
        }

        // Only now is the app installed. Everything that can fail has run, so a failed
        // installation leaves it unmarked and can simply be retried — marking it up front made a
        // app that configured nothing look installed and required editing the yml by hand.
        //
        // Still ahead of the node types on purpose: registerAppNodeTypes skips apps that
        // are not marked installed, so the flag has to be set before it, not after.
        const newApp = app.values;
        newApp.installed = true;
        // The configuration now matches what this container reports. From here the two only drift
        // apart again when a newer image registers, and that difference is the pending update.
        newApp.installedVersion = targetVersion;
        if (iconAssetHid) {
            newApp.icon = iconAssetHid;
        } else if (!icon && String(newApp.icon ?? '')) {
            // A reinstall of a package that ships no icon: the one recorded before the uninstall
            // is not this version's face — same disposal as an update that drops its icon. Only a
            // completed disposal clears the reference; a failed one keeps it reachable for later.
            try {
                await this._syncAppUserAvatar(appUserEmail, undefined);
                await this._discardIconAsset(String(newApp.icon));
                newApp.icon = undefined;
            } catch (error) {
                consoleWarn(`Removing the recorded icon of "${app.name}" failed: ${error instanceof Error ? error.message : String(error)}`);
            }
        }

        const changedApp = app.schema.build(newApp, app.values);

        // save in memory
        const appIndex = this._apps.findIndex((appOfList) => appOfList._hid.toString() === id.toString());
        if (appIndex >= 0) {
            this._apps[appIndex] = changedApp;
        }

        // save to configuration
        await ConfigurationDAO.getInstance().set(changedApp.values);
        await this._recordLocalServiceVersion(app.name, newApp.installedVersion);

        // Make the app's workflow node types available immediately —
        // registration is idempotent and refreshes already known app
        // node ids (host/port/schemas) with the current endpoint contract.
        installRun.setStep(appHid, 'nodeTypes', 'running');
        NodeTypeService.getInstance().registerAppNodeTypes();
        installRun.setStep(appHid, 'nodeTypes', 'done');

        installRun.finish(appHid, 'done');

        return responseToService;
    }

    /**
     * Add an app the core will manage: fetch its package and write down what it says it is.
     *
     * Nothing is started. The image is pulled, its manifest and configuration are read out of it
     * without running it, and the record that appears is built from what the package declares. What
     * the operator then reviews and installs is therefore a claim on disk, not a process that is
     * already running and talking to the network — and if they decide against it, nothing of the
     * app ever executed.
     *
     * @param input image reference, a unique network name (alias), and an optional pull source
     */
    public addManagedApp(input: { image: string; name?: string; pullSource?: string }): { provisioningId: string; alias: string } {
        const runtime = this._runtime;
        if (!runtime.available) {
            throw new AppError('runtimeUnavailable', 'Container management is disabled. Set containerRuntime.provider to "docker" to add managed apps.');
        }

        // The alias is the name the container will run under and the address other containers reach
        // it by. Derived from the image unless the caller says otherwise — the app's own name is
        // in the manifest, but that has not been read yet. An operator-chosen one is held to the
        // same rule as a manifest name (it serves the same three roles: container, hostname,
        // folder) and to uniqueness — a collision would hand it another app's credentials
        // folder and fail only at the container step, after everything was written.
        if (input.name !== undefined) {
            if (!APP_NAME_PATTERN.test(input.name)) {
                throw new AppError('badData', `"${input.name}" cannot be an app alias — lowercase letters, digits, "_", ".", "-", at most 32 characters.`);
            }
            // "-next" is the update's candidate suffix: an app under that alias would have its
            // container force-removed by any update of its "-next"-less sibling.
            if (input.name.endsWith('-next')) {
                throw new AppError('badData', `"${input.name}" cannot be an app alias — "-next" is reserved for update candidates.`);
            }
            if (this._usedAliases().has(input.name)) {
                throw new AppError('badData', `The alias "${input.name}" is already in use by another app.`);
            }
        }
        const alias = input.name ?? this._deriveAlias(input.image);

        // Reading a package means a pull, which is slow enough to watch: the add dialog polls the
        // step list while this runs, and the POST only returns the id to poll.
        const record: IProvisionRecord = {
            id: alias,
            alias,
            image: input.image,
            pull: 'pending',
            read: 'pending',
            record: 'pending',
            logs: [],
        };
        this._provisionings.set(alias, record);
        this._provisioningJobs.set(alias, this._provision(record, { pullSource: input.pullSource }));

        return { provisioningId: alias, alias };
    }

    /** Background provisioning: pull, read the package, write the record. Never throws — a failure
     *  lands on the record as an error step and a log line the dialog can show. */
    private async _provision(record: IProvisionRecord, opts: { pullSource?: string }): Promise<void> {
        const step = async <T>(key: 'pull' | 'read' | 'record', message: string, work: () => Promise<T>): Promise<T> => {
            record[key] = 'running';
            record.logs.push(message);
            const result = await work();
            record[key] = 'done';
            return result;
        };

        try {
            await step('pull', `Pulling ${record.image}…`, () => this._runtime.pull(record.image));
            record.logs.push('Image pulled.');

            const read = await step('read', 'Reading the package…', () => readFromImage(this._runtime, record.image));
            if (!read.manifest) {
                throw new AppError('badData', `${record.image} says nothing about what it is — an app needs a ${MANIFEST_FILE}.`);
            }
            const manifest = read.manifest;
            record.logs.push(`${manifest.label} ${manifest.version} (${manifest.name}).`);

            const app = await step('record', 'Writing the app record…', () =>
                this._recordManagedService(manifest, record, { pullSource: opts.pullSource, configurationPath: read.configurationPath }));
            record.appHid = app._hid.toString();
            record.logs.push('Ready to be reviewed and installed. The container starts once you install it.');
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            for (const key of ['pull', 'read', 'record'] as const) {
                if (record[key] === 'running') {
                    record[key] = 'error';
                }
            }
            record.error = message;
            record.logs.push(`Error: ${message}`);
        }
    }

    /**
     * Write the app record from what its package declares.
     *
     * The core assigns the address rather than asking for one: the alias it will run the container
     * under, and in dev the port it will publish. Everything else — who this is, which bundle it
     * owns, what version — is the manifest's word, which is the only word there is before the
     * app has ever run.
     */
    private async _recordManagedService(
        manifest: IAppManifest,
        record: IProvisionRecord,
        origin: { pullSource?: string; configurationPath?: string },
    ): Promise<App> {
        const hostReachable = ContainerRuntimeService.getInstance().hostReachable;

        const existing = this._apps.find((app) => app._hid.toString() === manifest.hid);
        if (existing) {
            throw new AppError('badData', `${manifest.label} is already added as "${existing.name}".`);
        }

        const values: IApp = {
            _hid: manifest.hid,
            type: 'app',
            name: manifest.name,
            label: manifest.label,
            description: manifest.description,
            bundle: manifest.bundle,
            version: manifest.version,
            // The alias is the container's one name: docker DNS resolves it, the host below is it,
            // and the config folder on this host is keyed by it. Persisted so every later container
            // run uses the name the operator chose at add time, not the manifest's.
            alias: record.alias,
            host: hostReachable ? 'localhost' : record.alias,
            port: MANAGED_APP_PORT,
            endpoints: [],
            managed: true,
            image: record.image,
            pullSource: origin.pullSource,
            // Where this app reads its own configuration — remembered so starting its container
            // never has to look into the image again.
            configurationPath: origin.configurationPath,
            installed: false,
        } as IApp;

        const app = new AppSchema().build(values);
        this._apps.push(app);
        await ConfigurationDAO.getInstance().set(app.values);
        return app;
    }

    /**
     * Derive a docker-safe container alias from an image reference (last path segment, tag/digest and
     * registry stripped), made unique against the apps the core already knows.
     * e.g. `ghcr.io/acme/shipping:1.0.0` → `shipping`.
     */
    private _deriveAlias(image: string): string {
        const withoutDigest = image.split('@')[0];
        const lastSegment = withoutDigest.substring(withoutDigest.lastIndexOf('/') + 1);
        const nameOnly = lastSegment.split(':')[0];
        const base = nameOnly.toLowerCase().replace(/[^a-z0-9_.-]/g, '-').replace(/^[-.]+|[-.]+$/g, '')
            // "-next" is reserved for update candidates — an image that happens to end in it must
            // not derive an alias whose container every sibling update would remove.
            .replace(/-next$/, '')
            || 'app';

        const used = this._usedAliases();

        if (!used.has(base)) {
            return base;
        }
        let suffix = 2;
        while (used.has(`${base}-${suffix}`)) {
            suffix += 1;
        }
        return `${base}-${suffix}`;
    }

    /**
     * Every name an app container may already live under.
     *
     * Three sources: the recorded host (the address the core calls), the *effective* container name
     * — for a managed app the alias, falling back to the name for records from before the field
     * existed, whose host is 'localhost' in dev mode and therefore says nothing — and the aliases of
     * adds still in flight.
     */
    private _usedAliases(): Set<string> {
        const used = new Set<string>();
        // The core's own update runs under fixed container names — an app claiming one of
        // them (or the name whose "-next" is the core's candidate) would be removed mid-update.
        used.add(CORE_UPDATER_CONTAINER);
        used.add(CORE_CANDIDATE_CONTAINER.replace(/-next$/, ''));
        for (const app of this._apps) {
            used.add(app.host);
            if (app.values.managed) {
                used.add(this._serviceAlias(app));
            } else {
                const alias = String(app.values.alias ?? '');
                if (alias) {
                    used.add(alias);
                }
            }
        }
        for (const record of this._provisionings.values()) {
            used.add(record.alias);
        }
        return used;
    }

    /** Resolve an app that the core actually manages a container for, or throw. */
    private _requireManagedContainer(id: string): { app: App; containerId: string } {
        const app = this._getAppById(id);
        if (!app.managed || !app.containerId) {
            throw new AppError('badData', `App ${app.name} is not core-managed; its container cannot be controlled.`);
        }
        return { app, containerId: app.containerId };
    }

    /** Run a container lifecycle op, then persist the freshly inspected status onto the ledger. */
    private async _controlContainer(id: string, op: (runtime: IContainerRuntime, containerId: string) => Promise<void>): Promise<App> {
        const { app, containerId } = this._requireManagedContainer(id);
        await op(this._runtime, containerId);
        const info = await this._runtime.inspect(containerId);

        const values = app.values;
        values.containerStatus = info.state;
        const updated = app.schema.build(values, app.values);

        const index = this._apps.findIndex((entry) => entry._hid.toString() === app._hid.toString());
        if (index >= 0) {
            this._apps[index] = updated;
        }
        await ConfigurationDAO.getInstance().set(updated.values);
        return updated;
    }

    /**
     * Make an app uninstalled again: the installation backwards, the data left alone.
     *
     * What goes: the container, the connection handed into its config folder, the app user
     * with its role and every api key it issued — the access, that is, not the records: the user is
     * soft-deleted, which is what invalidates the keys, and it stays resolvable so the `createdBy`
     * of everything the app ever wrote still names somebody. What deliberately stays: the delivered
     * configuration — it carries the structure the (untouchable) user data lives in, and removing
     * one without the other would only hide the data — the migration files and their tracking,
     * which describe what happened to exactly this data, and the record itself: image and alias
     * stay on it, so a reinstall is one review away.
     *
     * Every step treats "already gone" as done, so a failed uninstall is retried by simply running
     * it again; the record flips to uninstalled only at the end, once everything fallible ran.
     */
    public async uninstallService(id: string): Promise<{ uninstalled: boolean }> {
        return this._exclusively(id, () => this._performUninstall(id));
    }

    private async _performUninstall(id: string): Promise<{ uninstalled: boolean }> {
        const app = this._getAppById(id);
        if (!app.values.installed) {
            throw new AppError('badData', 'The app is not installed — a record without an installation is removed, not uninstalled.');
        }

        const appHid = app._hid.toString();
        const run = AppInstallDocumentService.getInstance();
        run.start(appHid, app.name, UNINSTALL_STEPS);

        const fail = (step: string, error: unknown): never => {
            const message = error instanceof Error ? error.message : String(error);
            run.setStep(appHid, step, 'failed', message);
            run.finish(appHid, 'failed', message);
            throw error;
        };

        run.setStep(appHid, 'container', 'running');
        try {
            if (app.values.managed) {
                const alias = this._serviceAlias(app);
                if (app.values.containerId) {
                    await this._runtime.remove(String(app.values.containerId)).catch(() => undefined);
                }
                // By name too, and the candidate leftover with it — whatever holds the alias goes.
                await this._runtime.remove(alias).catch(() => undefined);
                await this._runtime.remove(`${alias}-next`).catch(() => undefined);
                run.log(appHid, 'The image stays on the docker host — remove it there if nothing else uses it.');
            } else {
                run.log(appHid, 'External app — its process is not the core\'s to stop; its credentials die with the user below.');
            }
            run.setStep(appHid, 'container', 'done');
        } catch (error) {
            fail('container', error);
        }

        run.setStep(appHid, 'credentials', 'running');
        try {
            if (app.values.managed) {
                await removeAppCredentials(this._serviceAlias(app));
                run.log(appHid, 'The configuration folder itself stays — it is the operator\'s, and may hold the app\'s own files.');
            }
            run.setStep(appHid, 'credentials', 'done');
        } catch (error) {
            fail('credentials', error);
        }

        run.setStep(appHid, 'access', 'running');
        try {
            const removed = await UserService.getInstance().deleteServiceUsers(`${String(app.name)}@herp.app`);
            run.log(appHid, removed > 0
                ? `Deactivated ${removed} app user(s), their roles and every api key they issued — `
                    + 'the records stay so everything the app created still names its author.'
                : 'No app user found — an earlier attempt already deactivated it.');
            run.setStep(appHid, 'access', 'done');
        } catch (error) {
            fail('access', error);
        }

        run.setStep(appHid, 'record', 'running');
        try {
            // Only now is the app uninstalled: everything that can fail has run. Read fresh —
            // a registration may have replaced the instance while the steps above were running.
            const current = this._getAppById(id);
            const updated = current.values;
            updated.installed = false;
            updated.installedVersion = undefined;
            updated.installationChecksum = undefined;
            updated.updateChecksum = undefined;
            updated.containerId = undefined;
            updated.containerStatus = undefined;

            const changed = current.schema.build(updated, current.values);

            // Disk before memory: the guard at the top refuses uninstalled apps, so flipping
            // the list first would make a failed write unretryable — memory saying uninstalled,
            // the yml still saying installed, and a restart resurrecting the half-state.
            await ConfigurationDAO.getInstance().set(changed.values);
            const index = this._apps.findIndex((entry) => entry._hid.toString() === appHid);
            if (index >= 0) {
                this._apps[index] = changed;
            }
            this._invalidatePendingUpdates();
            run.setStep(appHid, 'record', 'done');
        } catch (error) {
            fail('record', error);
        }

        run.setStep(appHid, 'nodeTypes', 'running');
        NodeTypeService.getInstance().registerAppNodeTypes();
        run.setStep(appHid, 'nodeTypes', 'done');

        run.finish(appHid, 'done');
        return { uninstalled: true };
    }


    /**
     * Take an app out of the list — only ever a record without an installation.
     *
     * The complement of {@link uninstallService}: uninstalling leaves the record so a reinstall is
     * cheap, and removing is the explicit second decision that it is not wanted at all. The config
     * record is soft-deleted the way every configuration is.
     */
    public async removeService(id: string): Promise<void> {
        return this._exclusively(id, async () => {
            const app = this._getAppById(id);
            if (app.values.installed) {
                throw new AppError('badData', 'An installed app cannot be removed — uninstall it first.');
            }

            const index = this._apps.findIndex((entry) => entry._hid.toString() === app._hid.toString());
            if (index >= 0) {
                await ConfigurationDAO.getInstance().set({ ...this._apps[index].values, deleted: true });
                this._apps.splice(index, 1);
            }

            // The icon asset was the install's creation; with the record gone nothing references
            // it, and asset records have no garbage collection that would pick it up.
            const iconHid = String(app.values.icon ?? '') || undefined;
            if (iconHid) {
                await this._discardIconAsset(iconHid).catch(() => undefined);
            }

            // The provisioning that created a managed record keeps living in its own map — left
            // there, it reserves the alias against a re-add and reports a status for an app
            // that no longer exists.
            for (const [provisioningId, record] of this._provisionings) {
                if (record.appHid === app._hid.toString()) {
                    this._provisionings.delete(provisioningId);
                    this._provisioningJobs.delete(provisioningId);
                }
            }
        });
    }


    /**
     * Recreate a managed app's container from the image as it is on this host.
     *
     * The developer's loop: rebuild the image under the same tag, redeploy, watch it run. An
     * update cannot express this on purpose — updates are keyed by version, and a rebuild under
     * the same version is "you already have this". Nothing is read or applied here: the
     * configuration, credentials and consent are exactly where they were, only the container is
     * recreated, the same way the update's swap does it. The tag is trusted the way the operator's
     * own docker host is trusted; a pinned production install never needs this.
     */
    public async redeployService(id: string): Promise<{ containerId: string }> {
        return this._exclusively(id, async () => {
            const app = this._getAppById(id);
            if (!app.values.managed) {
                throw new AppError('badData', 'Only an app whose container the core runs can be redeployed.');
            }
            if (!app.values.installed) {
                throw new AppError('badData', 'The app is not installed — install it instead of redeploying it.');
            }

            // Strictly the same-version loop it is documented as. An image carrying a different
            // version is an update — and letting it run here would register that version ahead of
            // the update's candidate, satisfying the gate before the candidate ever boots.
            const packaged = await this._packagedVersion(String(app.values.image ?? ''));
            const installedVersion = this._installedVersionOf(app);
            if (packaged && installedVersion && packaged !== installedVersion) {
                throw new AppError(
                    'badData',
                    `The image carries version ${packaged} while ${installedVersion} is installed — that is an update. `
                    + `Review and apply it instead of redeploying.`,
                );
            }

            try {
                const containerId = await this._runContainer(app);
                await this._writeService(this._getAppById(id), { containerId, containerStatus: 'running' });
                return { containerId };
            } catch (error) {
                // Same protocol as the update's swap: the old container is already gone here, and a
                // dead id on the record would make every later start/stop/state call lie.
                await this._writeService(this._getAppById(id), { containerId: '', containerStatus: 'removed' })
                    .catch(() => undefined);
                throw error;
            }
        });
    }


    /**
     * What an app asks to have reachable from outside — its manifest's ingress, as the image states it.
     *
     * Read from the image rather than remembered on the record, for the same reason the version is:
     * the image is what will run, and a redeploy or an update can change what it asks for. An app
     * that asks for nothing answers with nothing, and an unreadable image is an error the operator
     * has to see — not silently "asks for nothing", which would look like consent.
     */
    public async getIngress(id: string): Promise<Array<IAppManifestIngress>> {
        const app = this._getAppById(id);
        if (!app.values.managed) {
            return [];
        }
        const manifest = await readManifestFromImage(this._runtime, String(app.values.image ?? ''));
        return manifest.ingress ?? [];
    }


    /**
     * Publish (or stop publishing) an app's ports on the docker host — the operator's half of ingress.
     *
     * The app asked, in its manifest; this is the answer, and everything the app may not decide
     * lives here: which host port, on which interface, and whether at all. Nothing is opened by
     * installing — an empty list is the default and always a valid answer.
     *
     * Written to the record, applied when the container is next created. Deliberately not a restart:
     * docker cannot rebind a running container, and quietly recreating one because a settings form
     * was saved is not something an operator asked for. The redeploy is theirs to trigger.
     */
    public async setPublishedPorts(id: string, ports: Array<IAppPublishedPort>): Promise<App> {
        const app = this._getAppById(id);
        if (!app.values.managed) {
            throw new AppError('badData', 'Only an app whose container the core runs can publish ports — an external app listens where its own host lets it.');
        }

        const declared = await this.getIngress(id);
        const cleaned: Array<IAppPublishedPort> = [];

        for (const entry of ports) {
            const container = Number(entry.container);
            const host = Number(entry.host);
            const protocol = entry.protocol ?? 'tcp';

            const match = declared.find((ingress) => ingress.port === container && (ingress.protocol ?? 'tcp') === protocol);
            if (!match) {
                throw new AppError(
                    'badData',
                    `This app does not serve ${container}/${protocol} — it declares ${declared.length ? declared.map((ingress) => `${ingress.port}/${ingress.protocol ?? 'tcp'}`).join(', ') : 'no ingress at all'}.`
                    + ` Publishing a port nothing listens on would only open the host.`,
                );
            }
            if (!Number.isInteger(host) || host < 1 || host > 65535) {
                throw new AppError('badData', `"${entry.host}" is not a host port (1-65535).`);
            }
            if (cleaned.some((other) => other.container === container && (other.protocol ?? 'tcp') === protocol)) {
                throw new AppError('badData', `${container}/${protocol} is mapped twice — a container port appears on the host once.`);
            }

            cleaned.push({
                container,
                host,
                protocol,
                ...(entry.bindAddress?.trim() ? { bindAddress: entry.bindAddress.trim() } : {}),
            });
        }

        this._assertNoPortConflict(app, cleaned);

        return await this._writeService(app, { publishedPorts: cleaned });
    }


    /**
     * Refuse a mapping another app on this host already holds.
     *
     * Docker would refuse it too, but only when the container is created — which is during an
     * install or a redeploy, with the old container already gone. Caught here it is a message in a
     * settings form; caught there it is a failed deployment. Two bindings collide when they share
     * host port and protocol AND their interfaces overlap — and "all interfaces" overlaps with
     * every address, which is exactly why the default is the one that collides most.
     */
    private _assertNoPortConflict(app: App, ports: Array<IAppPublishedPort>): void {
        const overlaps = (a?: string, b?: string): boolean => !a || !b || a === b;

        for (const port of ports) {
            for (const other of this._apps) {
                if (other._hid.toString() === app._hid.toString()) {
                    continue;
                }
                const taken = (other.values.publishedPorts ?? []).find((entry) =>
                    Number(entry.host) === port.host
                    && (entry.protocol ?? 'tcp') === (port.protocol ?? 'tcp')
                    && overlaps(entry.bindAddress, port.bindAddress),
                );
                if (taken) {
                    throw new AppError(
                        'badData',
                        `Host port ${port.host}/${port.protocol ?? 'tcp'}${port.bindAddress ? ` on ${port.bindAddress}` : ''} is already published by "${other.values.label || other.values.name}".`
                        + ` Pick another port, or bind the two to different interfaces.`,
                    );
                }
            }
        }
    }


    /**
     * Re-apply the delivered configuration of an installed app, under the consent on record.
     *
     * Drift repair: somebody edited what an app delivered, and the way back to the delivered
     * state should not require faking an update. The package is read again and must hash to the
     * recorded consent — the ensure operations are idempotent, so re-applying what was already
     * agreed to is safe by construction. A package that no longer matches is refused: new content
     * is an update's business, version bump and review included.
     */
    public async reapplyConfiguration(id: string): Promise<{ reapplied: boolean }> {
        return this._exclusively(id, async () => {
            const app = this._getAppById(id);
            if (!app.values.installed) {
                throw new AppError('badData', 'The app is not installed — install it instead.');
            }

            // A consent recorded under the old integrity format (bcrypt, or none at all) can never
            // match — but the package did not change, and saying it did would send the operator
            // hunting a difference that does not exist.
            const recorded = String(app.values.installationChecksum ?? '');
            if (!/^[0-9a-f]{64}$/.test(recorded)) {
                throw new AppError(
                    'invalidChecksum',
                    'The consent on record predates the current integrity format, so nothing can be verified against it. '
                    + 'The next reviewed update re-records it — drift repair works from then on.',
                );
            }

            const { data: response } = await this._readInstallation(app);
            if (this._installationChecksum(response, String(app.values.version ?? '')) !== recorded) {
                throw new AppError(
                    'invalidChecksum',
                    'The package no longer matches what was installed. Raise the version and go through the update — '
                    + 're-applying unreviewed content would bypass the consent the review records.',
                );
            }

            // The same gate the install and the update run before their first write: the checksum
            // proves the payload was consented to, not that the environment still satisfies it —
            // and drift repair's premise is that somebody edited exactly that environment.
            await validateAppConfigurations(response.configurations);

            await applyAppConfigurations(app.name, response.configurations);
            return { reapplied: true };
        });
    }


    /** Start a managed app's container. */
    public startService(id: string): Promise<App> {
        return this._controlContainer(id, (runtime, containerId) => runtime.start(containerId));
    }

    /** Stop a managed app's container. */
    public stopService(id: string): Promise<App> {
        return this._controlContainer(id, (runtime, containerId) => runtime.stop(containerId));
    }

    /** Restart a managed app's container (replaces the SDK process-exit self-restart). */
    public restartService(id: string): Promise<App> {
        return this._controlContainer(id, (runtime, containerId) => runtime.restart(containerId));
    }

    /**
     * Live docker state of a managed app's container, for the manage page to poll — so a crashed
     * container is reflected instead of the last persisted status. Non-managed / unknown ⇒ 'unknown'.
     */
    public async getContainerState(id: string): Promise<{ state: string }> {
        const app = this._getAppById(id);
        if (!app.managed || !app.containerId) {
            return { state: 'unknown' };
        }
        try {
            const info = await this._runtime.inspect(app.containerId);
            return { state: info.state };
        } catch {
            return { state: 'unknown' };
        }
    }

    /**
     * The polled view of a managed-app add: the ordered step list with per-step status, plus the
     * log. Every step is settled by the background job, so nothing has to be inferred from container
     * state any more — there is no container yet.
     */
    public async getProvisioning(id: string): Promise<IProvisionView | undefined> {
        const record = this._provisionings.get(id);
        if (!record) {
            return undefined;
        }

        const failed = [record.pull, record.read, record.record].includes('error');

        return {
            id: record.id,
            alias: record.alias,
            steps: [
                { key: 'pull', label: 'Pull image', status: record.pull },
                { key: 'read', label: 'Read the package', status: record.read },
                { key: 'record', label: 'Add the app', status: record.record },
            ],
            logs: record.logs,
            overall: failed ? 'failed' : record.appHid ? 'registered' : 'running',
            serviceId: record.appHid,
        };
    }

    /**
     * Drop a provisioning that failed, and the app record if one was written.
     *
     * Nothing was started, so there is no container to clean up — the record is all that can be
     * left behind, and only when the failure came after it was written.
     */
    public async removeProvisioning(id: string): Promise<void> {
        const record = this._provisionings.get(id);

        if (record?.appHid) {
            const index = this._apps.findIndex((app) => app._hid.toString() === record.appHid);
            // An installed app is not a leftover of a failed add — removing that is uninstalling.
            if (index >= 0 && !this._apps[index].values.installed) {
                await ConfigurationDAO.getInstance().set({ ...this._apps[index].values, deleted: true });
                this._apps.splice(index, 1);
            }
        }

        this._provisionings.delete(id);
        this._provisioningJobs.delete(id);
    }

    /** Test seam — await a provisioning's background job (pull + run) to completion. */
    public async awaitProvisioning(id: string): Promise<void> {
        await this._provisioningJobs.get(id);
    }

    /**
     * Returns an app with a specific id
     *
     * @return {*}  {Array<App>}
     * @memberof AppService
     */
    getAppById(id: string): App {
        return this._apps.find(app => app._hid.toString() === id);
    }


    /**
     * gets status information from a task of an app
     *
     * @param {string} id identification of an registered app
     * @return {*}  {App}
     * @memberof AppService
     */
    public async getTaskStatus(id: string, taskName: string): Promise<IAppTaskResponse<any>> {
        const app = this._getAppById(id);
        const endpoints = (app.endpoints ?? []) as Array<{ task?: { name: string; path: string } }>;
        const task = endpoints.find(e => e.task && e.task.name === taskName);

        // A status poll is a soft request: the UI checks every task when
        // the manage page opens. An unknown task, an instant task with no
        // status route, or an offline app are all "nothing running"
        // here — return done:true instead of throwing, so the poll never
        // surfaces a 500 the user sees as an error toast. Genuine offline
        // is reported by the dedicated health probe instead.
        if (!task?.task?.path) {
            return { data: undefined, done: true };
        }

        try {
            const response = await Axios.get<IAppTaskResponse<any>>(
                `http://${app.host}:${app.port}${task.task.path}`,
                { timeout: 5000 },
            );
            return response.data;
        } catch (e) {
            return { data: undefined, done: true };
        }
    }

    /**
     * starts a task of an app
     *
     * @param {string} id identification of an registered app
     * @return {*}  {App}
     * @memberof AppService
     */
    public async startTask(id: string, taskName: string): Promise<IAppTaskResponse<any>> {
        const app = this._getAppById(id);
        const task = app.endpoints.find(e => e.task && e.task.name === taskName);

        // An unknown name is the caller's mistake and deserves saying so — reading `.path` off
        // nothing turned it into a 500 with a stack trace instead.
        if (!task?.task?.path) {
            throw new AppError('badData', `The app offers no task named "${taskName}".`);
        }

        // Bounded like every other call to an app: a start answers immediately (202 for long
        // work), so an app that does not answer within this is simply not reachable.
        const response = await Axios.post<IAppTaskResponse<any>>(
            `http://${app.host}:${app.port}${task.task.path}`,
            {},
            { timeout: 15000 },
        ).catch(() => {
            throw new AppError('noConnection', "no connection to app");
        });

        return response.data;
    }

    /**
     * On-demand liveness probe. Pings the app's auto-registered
     * GET /health and reports whether it answered. Never throws on a
     * dead app — an offline result is a normal answer here, so the
     * caller (UI indicator) gets a structured `{online:false, message}`
     * instead of an error to render.
     *
     * @param {string} id identification of a registered app
     */
    public async checkHealth(id: string): Promise<IAppHealthStatus> {
        const app = this._getAppById(id);
        const checkedAt = new Date().toISOString();

        try {
            const response = await Axios.get<IAppHealth>(
                `http://${app.host}:${app.port}/health`,
                { timeout: 5000 },
            );
            return { online: true, health: response.data, checkedAt };
        } catch (e) {
            const message = e instanceof Error ? e.message : "App did not respond";
            return { online: false, message, checkedAt };
        }
    }
}

// Singleton export
export default AppService;
