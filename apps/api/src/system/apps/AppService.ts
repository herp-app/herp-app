import type { IApp } from './model/App.js';
import type { IListResponse, IListSort } from '../utils/query/IQuery.js';
import type { IPermission } from '../permissions/Permission.js';
import type { IAppDocs, IAppLogLine, IAppTaskResponse, IAppHealth, IAppHealthStatus, IAppIcon, IAppIngressPort, IAppMigration, IAppPublishedPort, IAppRelease, IAppReleaseImage, IAppManifest, IAppManifestSidecar, IAppManifestVolume, IAppOwnSettings, IAppPublicApi, IAppSettingsUpdate } from 'herp-types';
import { Readable } from 'node:stream';
import AssetService from '../assets/AssetService.js';
import AssetTypeService from '../assetTypes/AssetTypeService.js';
import { IMAGE_ASSET_TYPE } from '../assetTypes/AssetTypeSystemConfigurations.js';
import ThumbnailService from '../assets/ThumbnailService.js';
import MongoAdapter from '../../adapters/MongoAdapter.js';
import ConfigurationService from '../configurations/ConfigurationService.js';
import _ from 'lodash';
import App from './model/App.js';
import AppSchema from './model/AppSchema.js';
import { createHash } from 'node:crypto';
import Semver from 'semver';
import * as Generator from 'generate-password';
import ConfigurationDAO from '../configurations/ConfigurationDAO.js';
import { APP_INSTANCE_TYPE, hasAppInstanceFields, mergeAppRecord, persistApp, splitAppRecord, untrustedInstanceKeys } from './model/appInstance.js';
import AppInstanceSchema, { type AppInstance } from './model/AppInstanceSchema.js';
import { appOwnedHid } from './model/appOwnedHid.js';
import Axios from 'axios';
import AppError from './AppError.js';
import DataError from '../systemLogMessages/DataError.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import type { SystemLogVariant } from '../systemLogMessages/SystemLogMessageError.js';
import { AppInstallSchema } from './model/AppInstallSchema.js';
import UserService from '../user/UserService.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import { consoleError, consoleLog, consoleWarn } from '../utils/helper.js';
import { buildQueryParameters, matchesFreeText } from '../utils/query/QueryUtils.js';
import { Query } from 'mingo';
import Filter from '../filters/Filter.js';
import ContentService from '../content/ContentService.js';
import { applyAppMigrations, selectMigrations, validateAppMigrations } from './configuration/applyAppMigrations.js';
import MigrationService from '../migrations/MigrationService.js';
import { selectReleases } from './package/appReleases.js';
import { applyAppConfigurations } from './configuration/applyAppConfigurations.js';
import AppInstallDocumentService, { UNINSTALL_STEPS, UPDATE_STEPS } from './model/AppInstallDocument.js';
import { validateAppConfigurations } from './configuration/validateAppConfigurations.js';
import { appConfigurationChanges } from './configuration/appConfigurationChanges.js';
import type { IInstallationRead } from './package/installationSource.js';
import type { PullNoteKey } from './update/pullDecision.js';
import { readFromEndpoint, readFromImage, readManifestFromImage } from './package/installationSource.js';
import { storeAppIcon, discardIconAsset, syncAppUserAvatar } from './package/appIcon.js';
import { getIngress, setPublishedPorts } from './container/publishedPorts.js';
import { setPublicApiPrefix } from './model/publicApiPrefix.js';
import { setSidecarChoices } from './container/sidecars.js';
import { MANAGED_APP_PORT, appAlias, configMountPath, containerEnvironment, runCandidate, runContainer } from './container/runContainer.js';
import type { IAppLogsQuery } from './container/containerControl.js';
import { getAppLogs, getContainerState, restartApp, startApp, stopApp } from './container/containerControl.js';
import AppProvisioning, { type IProvisionView } from './container/provisioning.js';
import { performInstall } from './install/performInstall.js';
import { performUninstall, removeApp } from './install/performUninstall.js';
import { getUpdateInfo, performUpdate } from './update/performUpdate.js';
import { releaseImagesFor } from './package/releaseImages.js';
import { reconcileApps, seedLocalVersions } from './registration/reconcile.js';
import { registerApp } from './registration/registerApp.js';
import { getInstallInfo } from './install/installInfo.js';
import { getAppDocs } from './package/appDocs.js';
import AppSettingsService, { type IAppSettingsViewData } from './settings/AppSettingsService.js';
import type { AppSettings } from './settings/AppSettingsSchema.js';
import { reapplyConfiguration } from './install/reapplyConfiguration.js';
import { redeployApp } from './container/redeploy.js';
import { checkAllForUpdates, checkForUpdate, getPendingUpdate, getPendingUpdates, packagedVersion } from './update/pendingUpdates.js';
import { getTaskStatus, startTask } from './process/appTasks.js';
import { checkHealth } from './process/appHealth.js';
import { hasAppCredentials, internalApiAddress, removeAppCredentials, appConfigDirectory, writeAppCredentials } from './package/appCredentials.js';
import { DEFAULT_CONFIGURATION_PATH, MANIFEST_FILE, releaseImageRefsOf, APP_NAME_PATTERN } from 'herp-types/app';
import { stableStringify } from 'herp-types/utils';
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

/**
 * @file The registry of apps: the one list of app records the core knows, loaded at boot and kept
 * correct at every write, and the consent digest over what an app would install (its permissions,
 * configuration, migrations, notes, its sidecars and its ask to act as the user). The flows that act on an app —
 * registration, install, update, provisioning, containers and their logs, settings, readme and documentation —
 * live in their own folders and reach the list through the seams this service offers. The docs of
 * a running app are cached here by image id. The choice of optional sidecars can change here after
 * the install. A running install can hold its mark in memory only, and every write of that record
 * to disk then keeps the values from before (see `holdInstallMark`).
 */

/**
 * A change to an app record: a value replaces, `null` clears. The settings schema needs the
 * second — an opaque field keeps its stored value when its key is merely absent.
 */
export type AppRecordPatch = { [K in keyof IApp]?: IApp[K] | null };

export interface IAppInstallation {
    configurations: Array<{
        type: string;
        name: string;
    }>;
    permissions: Array<IPermission>;
    migrations?: Array<IAppMigration>;
    /** Raw release notes, all the app knows about; the core picks the range it needs. */
    releases?: Array<IAppRelease>;
    /** The manifest's actAsUser, present only when true: part of the hashed payload, so the
     *  operator's consent covers it and a package without it hashes as it always did. */
    actAsUser?: boolean;
    /** The manifest's public api ask, present only when asked for; hashed like actAsUser. */
    publicApi?: IAppPublicApi;
    /** The manifest's sidecars, present only when it has some; hashed like actAsUser. */
    sidecars?: Array<IAppManifestSidecar>;
    /** The manifest's volumes, present only when it has some; hashed like actAsUser. */
    volumes?: Array<IAppManifestVolume>;
}

/** What the operator decides at an install, next to the consent. */
export interface IAppInstallOptions {
    /** The choice for the optional sidecars, by name. A sidecar without an entry follows its default. */
    sidecars?: Record<string, boolean>;
}

/**
 * Service singleton to work with apps
 *
 * @class AppService
 */
class AppService {
    private static instance: AppService;

    private _apps: Array<App> = [];

    /** Adding a managed app — the pull/read/record flow and its in-flight state. */
    private _provisioning = new AppProvisioning(this);

    /** In-progress / recently-finished managed-app adds, keyed by provisioning id (the alias). */
    /** Apps with an install or update in flight. One writer per app: a second request
     *  interleaving with the first would double the user step, race the migration sequence and
     *  corrupt the shared install document — the live document lets the second admin watch instead. */
    private _activeRuns: Set<string> = new Set();

    /** When each app last registered itself — the freshness the candidate gate requires. */
    private _registrationTimes: Map<string, number> = new Map();

    /**
     * The install marks that are only in memory, by app hid, with the values the record had before.
     * A running install holds its mark from before the first boot of the app until its final
     * record. While it is held, every write of that record to disk keeps the values from before.
     * So a core that dies during the install boots with the record as it was before, and the
     * install can simply run again.
     */
    private _heldInstallMarks: Map<string, AppRecordPatch> = new Map();

    /** The aggregate pending-updates answer, cached briefly: the managed half reads an image
     *  manifest from the docker host per app, and the list polls. */
    /** @internal The list badge's briefly cached answer — see `update/pendingUpdates.ts`. */
    public pendingUpdatesCache?: { at: number; updates: Array<{ appHid: string; version: string }> };
    /** Bumped on every invalidation — a recompute that started before the bump must not re-cache
     *  its pre-change answer over a fresher one (last-writer-wins race). */
    /** @internal Bumped whenever something invalidates that answer mid-flight. */
    public pendingUpdatesGeneration = 0;
    /** @internal What the discovery sweep last reported per registry (`registry:<host>`) or image
     *  (`image:<ref>`) — a lasting condition is logged when it starts, not every hour; see
     *  `update/pendingUpdates.ts`. */
    public sweepNotes: Map<string, PullNoteKey> = new Map();

    /**
     * The readme, documentation and release note of an app, by the id of the image they are read
     * from. An image id never changes its content, so an entry never goes stale. It holds the
     * promise, so requests at the same time share one read, and a broken package is read once.
     */
    public readonly docsCache: Map<string, Promise<IAppDocs>> = new Map();

    /** Drop the aggregate answer AND outdate every recompute already in flight. */
    private _invalidatePendingUpdates(): void {
        this.pendingUpdatesGeneration += 1;
        this.pendingUpdatesCache = undefined;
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
        // An app is two configurations: the record that travels with the tree, and this
        // installation's instance (host, container, …) kept beside it — see appInstance.ts.
        const configurationService = ConfigurationService.getInstance();
        const configApp = await configurationService.getConfigurationsByType('app');
        const instances = await configurationService.getConfigurationsByType(APP_INSTANCE_TYPE);
        // Not setConfiguration: its save-back would write the merged record through the
        // configuration layer in one piece, undoing the split.
        for (const configuration of configApp) {
            const instance = instances.find((entry) => entry.name === configuration.name);
            const merged = mergeAppRecord(configuration, instance) as IApp;
            let app: App;
            try {
                app = new AppSchema().build(merged) as App;
            } catch (e) {
                consoleLog(`The configuration ${merged.name} is not valid`, e);
                continue;
            }
            for (const message of untrustedInstanceKeys(instance, app._hid.toString())) {
                consoleWarn(message);
            }
            const index = this._apps.findIndex((entry) => entry.name === merged.name && entry.bundle.toString() === merged.bundle.toString());
            if (index >= 0) {
                this._apps[index] = app;
            } else {
                this._apps.push(app);
            }
            // The schema completed the record (a missing hid, say), or a record from before the
            // split still carries its installation state: persist it as the two documents now, so
            // the committed file is clean without waiting for the app's next registration.
            if (!_.isEqual(merged, app.values) || hasAppInstanceFields(configuration)) {
                if (hasAppInstanceFields(configuration)) {
                    consoleLog(`Moving the installation state of app "${app.name}" into its ${APP_INSTANCE_TYPE} configuration`);
                }
                await persistApp(app.values);
            }
        }

        // A core that died while an update waited on its candidate leaves a "<alias>-next"
        // container running with nobody left to remove it — and it keeps re-registering a version
        // that is not installed. Sweep the known names at boot, best-effort.
        if (this._runtime.available) {
            for (const app of this._apps) {
                if (app.values.managed) {
                    await this._runtime.remove(`${appAlias(app)}-next`).catch(() => undefined);
                }
            }
        }

        // Installs that predate the environment-local completion marker get it seeded from the
        // record: nothing could have yml-deployed before the marker existed, so what the record
        // says installed IS what this environment completed.
        await seedLocalVersions(this);

        // The hourly discovery — a registry HEAD per app, a pull only for the images that moved.
        // Without it a managed app never learns about a newer version unless the operator asks
        // by hand. `updateCheckIntervalMs: 0` turns it off.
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


    /** The kept background job, so tests and callers can await what boot fired. */
    private _reconcileJob: Promise<void> | undefined;

    /** Boot's entry: fire-and-forget, never throws — failures are per-app log entries. */
    public reconcileInBackground(): void {
        this._reconcileJob = this.reconcileServices().catch(() => undefined);
    }

    /**
     * Converge every managed record to what its deployed yml prescribes — see
     * `registration/reconcile.ts`, which is where the rules of that convergence live.
     */
    public reconcileServices(): Promise<void> {
        return reconcileApps(this);
    }

    /** Await the background reconcile, if one was fired. */
    public awaitReconcile(): Promise<void> {
        return this._reconcileJob ?? Promise.resolve();
    }

    /**
     * Which installed apps have a newer version waiting, and the sweep that goes looking.
     *
     * Both live in `update/pendingUpdates.ts` — reading a version commits to nothing, which is
     * what separates them from the review and the update itself.
     */
    public getPendingUpdates(): Promise<{ updates: Array<{ appHid: string; version: string }>; checkedAt: number }> {
        return getPendingUpdates(this);
    }

    /** Ask every managed app's registry whether its image moved, pull the ones that did — the hourly discovery. */
    public checkAllForUpdates(): Promise<void> {
        return checkAllForUpdates(this);
    }

    /** A newer version waiting for this app, without pulling — see {@link getPendingUpdates}. */
    public getPendingUpdate(appHid: string): Promise<{ version: string } | undefined> {
        return getPendingUpdate(this, appHid);
    }

    /** Fetch the image again and report whether it brings a newer version. */
    public checkForUpdate(appHid: string, image?: string): Promise<{ version: string } | undefined> {
        return checkForUpdate(this, appHid, image);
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
            .update(stableStringify({ version, installation: configuration }))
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
     * The seam the extracted flows reach the service through.
     *
     * Install, update, provisioning and the container calls live in their own files, but they all
     * work on the one list of apps this singleton owns. Rather than handing each of them the
     * private fields, they get these four: look one up, change one, read the list, reach the
     * runtime. Public because another module calls them, `@internal` because nothing outside
     * `system/apps` should — resolvers use the named operations above.
     *
     * @internal
     */
    public requireAppById(id: string): App {
        return this._getAppById(id);
    }

    /** @internal Change an app's record and persist it — see {@link requireAppById}. */
    public writeApp(app: App, patch: AppRecordPatch): Promise<App> {
        return this._writeService(app, patch);
    }

    /**
     * @internal Put the install mark on the record in memory only. The disk keeps the values from
     * before until {@link releaseInstallMark}, see {@link _heldInstallMarks}.
     */
    public holdInstallMark(app: App, mark: AppRecordPatch): App {
        const before: AppRecordPatch = {};
        for (const field of Object.keys(mark)) {
            // The field union has differing value types, which narrows the assignment target to
            // `never`. The key comes from the patch, so writing through an index is safe.
            (before as Record<string, unknown>)[field] = (app.values as Record<string, unknown>)[field] ?? null;
        }
        this._heldInstallMarks.set(app._hid.toString(), before);
        return this._setInMemory(app, mark);
    }

    /**
     * @internal End the hold of an install mark. With `takeBack` the record in memory gets the
     * values it had before the mark again. Without it the caller writes the final record next.
     */
    public releaseInstallMark(id: string, takeBack: boolean): void {
        const app = this._getAppById(id);
        const hid = app._hid.toString();
        const before = this._heldInstallMarks.get(hid);
        this._heldInstallMarks.delete(hid);
        if (takeBack && before) {
            this._setInMemory(app, before);
        }
    }

    /**
     * @internal Write a record to disk. A held install mark stays off the disk: the record is
     * written with the values it had before the mark. The values are taken when this is called.
     */
    public persistRecord(values: IApp): Promise<void> {
        const before = this._heldInstallMarks.get(String(values._hid ?? ''));
        if (!before) {
            return persistApp(values);
        }
        return persistApp(new AppSchema().build({ ...values, ...before } as IApp, values).values as IApp);
    }

    /** @internal Every app the core knows, as the service holds them. */
    public get allApps(): Array<App> {
        return this._apps;
    }

    /** @internal The container runtime this instance is configured with. */
    public get containerRuntime(): IContainerRuntime {
        return this._runtime;
    }

    /** @internal What an app would install — from its image, or from the app itself. */
    public readInstallation(app: App, image?: string): Promise<IInstallationRead> {
        return this._readInstallation(app, image);
    }

    /** @internal What the image on this host says its version is, or nothing if it cannot be read. */
    public packagedVersion(image: string): Promise<string> {
        return packagedVersion(this, image);
    }

    /** @internal The consent digest over a package — see the private one for why it is a digest. */
    public installationChecksum(configuration: IAppInstallation, version: string): string {
        return this._installationChecksum(configuration, version);
    }

    /**
     * @internal Whether a package IS what a recorded consent covers — the one way to check one.
     *
     * An empty consent covers nothing: a record without one is never treated as reviewed.
     */
    public matchesInstallationChecksum(configuration: IAppInstallation, version: string, recorded: string): boolean {
        return Boolean(recorded) && this._installationChecksum(configuration, version) === recorded;
    }

    /** @internal The version the configuration on record is at. */
    public installedVersionOf(app: App): string {
        return this._installedVersionOf(app);
    }

    /** @internal Remember which version of an app this core has, for the deploy's version file. */
    public recordVersion(name: unknown, version: unknown): Promise<void> {
        return this._recordLocalServiceVersion(name, version);
    }

    /** @internal Drop the cached "is an update pending" answer — something changed that decides it. */
    public forgetPendingUpdates(): void {
        this._invalidatePendingUpdates();
    }

    /** @internal Forget the adds that produced this app — its record is going. */
    public forgetProvisioningFor(appHid: string): void {
        this._provisioning.forgetFor(appHid);
    }

    /** @internal Remember that this app just registered — the update gate compares against it. */
    public noteRegistration(appHid: string, at: number): void {
        this._registrationTimes.set(appHid, at);
    }

    /** @internal When this app last registered itself, as epoch millis. */
    public lastRegistrationAt(appHid: string): number {
        return this._registrationTimes.get(appHid) ?? 0;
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
    public getApps(args?: { limit?: number; skip?: number; sort?: IListSort; filter: Filter; q?: string; }): IListResponse<App> {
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
            const docs = this._apps.map(e => e.values).filter(e => matchesFreeText(e, args.q));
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

    /** Change an app's record and persist it, in memory and on disk. */
    private async _writeService(app: App, patch: AppRecordPatch): Promise<App> {
        const updated = this._setInMemory(app, patch);
        await this.persistRecord(updated.values);
        return updated;
    }

    /** Change an app's record in memory only. */
    private _setInMemory(app: App, patch: AppRecordPatch): App {
        const updated = app.schema.build({ ...app.values, ...patch } as IApp, app.values);

        const index = this._apps.findIndex((entry) => entry._hid.toString() === app._hid.toString());
        if (index >= 0) {
            this._apps[index] = updated;
        }
        return updated;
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
     * An app reporting in, on every start — the unauthenticated registration endpoint's target.
     *
     * What a registration may say, and what is never its to claim, is in `registration/registerApp.ts`.
     */
    public registerApp(appConfiguration: IApp, signedBy?: string) {
        return registerApp(this, appConfiguration, signedBy);
    }

    /** What installing this app would apply, and arming the consent — see `install/installInfo.ts`. */
    public getInstallInfo(id: string) {
        return getInstallInfo(this, id);
    }


    /**
     * What a pending update would apply, and arming the consent for it.
     *
     * The review and the update itself live in `update/performUpdate.ts`.
     */
    public getUpdateInfo(id: string) {
        return getUpdateInfo(this, id);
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
        return this._exclusively(id, () => performUpdate(this, id));
    }

    /**
     * installs a registered app
     *
     * @param {string} id
     * @return {*}  {App}
     * @memberof AppService
     */
    public async installApp(id: string, options?: IAppInstallOptions) {
        return this._exclusively(id, () => performInstall(this, id, false, options));
    }

    /** @internal Whether an install/update/uninstall of THIS app is in flight. */
    public isRunning(appHid: string): boolean {
        return this._activeRuns.has(appHid);
    }

    /** Whether any app install/update/uninstall is in flight — the core's own update refuses
     *  to start under one, and this is the other direction's guard. */
    public hasActiveRuns(): boolean {
        return this._activeRuns.size > 0;
    }

    /** @internal Run work under this app's install/update lock — see {@link requireAppById}. */
    public exclusively<T>(id: string, run: () => Promise<T>): Promise<T> {
        return this._exclusively(id, run);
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
        return this._exclusively(id, () => performUninstall(this, id));
    }

    /**
     * Take an app out of the list — only ever a record without an installation.
     *
     * The complement of {@link uninstallService}, and the explicit second decision that the app is
     * not wanted at all. The flow itself is in `install/performUninstall.ts`.
     */
    public removeService(id: string): Promise<void> {
        return this._exclusively(id, () => removeApp(this, id));
    }


    /**
     * Recreate a managed app's container from the image as it is on this host — the developer's
     * loop, in `container/redeploy.ts`.
     */
    public redeployService(id: string): Promise<{ containerId: string }> {
        return this._exclusively(id, () => redeployApp(this, id));
    }

    /** Re-apply the delivered configuration under the consent on record — drift repair. */
    public reapplyConfiguration(id: string): Promise<{ reapplied: boolean }> {
        return this._exclusively(id, () => reapplyConfiguration(this, id));
    }


    /**
     * What an app asks to have reachable from outside, and the operator's answer to it.
     *
     * Both live in `container/publishedPorts.ts`, where the rules about who decides what are
     * written down; the service only owns the record they read and write.
     */
    public getIngress(id: string): Promise<Array<IAppIngressPort>> {
        return getIngress(this, id);
    }

    /** Publish (or stop publishing) an app's ports — see {@link getIngress}. */
    public setPublishedPorts(id: string, ports: Array<IAppPublishedPort>): Promise<App> {
        return setPublishedPorts(this, id, ports);
    }

    /** Moves an app's granted public api to another prefix, or takes it away with `null`. */
    public setPublicApiPrefix(id: string, prefix: string | null): Promise<App> {
        return setPublicApiPrefix(this, id, prefix);
    }

    /**
     * Changes which optional sidecars run on this installation. Applied at the next redeploy — see
     * `container/sidecars.ts`.
     */
    public setSidecarChoices(id: string, choices: Record<string, boolean>): Promise<App> {
        return this._exclusively(id, () => setSidecarChoices(this, id, choices));
    }


    /**
     * An app's settings as the admin form reads them — the values live in their own document, see
     * `settings/AppSettingsService.ts`; the schema is this record's.
     */
    public getSettings(id: string): Promise<IAppSettingsViewData> {
        return AppSettingsService.getInstance().view(this._getAppById(id));
    }

    /** Save an app's settings: the whole document, checked against the schema on the record. `actor` names who saved. */
    public setSettings(id: string, update: IAppSettingsUpdate, actor: string): Promise<IAppSettingsViewData> {
        return AppSettingsService.getInstance().save(this._getAppById(id), update, actor);
    }

    /** The settings an app runs with, as the app itself reads them, secrets in plain text — refused while they do not fit. */
    public getOwnSettings(app: App): Promise<IAppOwnSettings> {
        return AppSettingsService.getInstance().ownSettings(app);
    }

    /**
     * The app a user is the app user of — `<name>@herp.app`, exactly the address the installation
     * gives it (the user store compares addresses exactly too, so another spelling is another
     * user). None when two records carry the name: an identity that is not unique is not guessed.
     * Only the address is matched here; whether the user really is that app's user is the
     * caller's to check.
     */
    public findAppOfUserEmail(email: string): App | undefined {
        if (!email) {
            return undefined;
        }
        const matches = this._apps.filter((app) => `${app.name}@herp.app` === email);
        return matches.length === 1 ? matches[0] : undefined;
    }


    /**
     * Start a managed app's container and its sidecars — the container calls live in
     * `container/containerControl.ts`. Like a deploy it runs under the lock of the app, because it
     * writes the sidecar containers of the record and may wait for the app to register.
     */
    public startService(id: string): Promise<App> {
        return this._exclusively(id, () => startApp(this, id));
    }

    /** Stop a managed app's container and its sidecars. */
    public stopService(id: string): Promise<App> {
        return this._exclusively(id, () => stopApp(this, id));
    }

    /** Restart a managed app's container and its sidecars. */
    public restartService(id: string): Promise<App> {
        return this._exclusively(id, () => restartApp(this, id));
    }

    /**
     * The readme, the documentation and the release note of the running version, for the page of
     * the app. Read on demand, never stored (see `package/appDocs.ts`).
     */
    public getAppDocs(id: string): Promise<IAppDocs> {
        return getAppDocs(this, id);
    }

    /** Live docker state of a managed app's container, for the manage page to poll. */
    public getContainerState(id: string): Promise<{ state: string }> {
        return getContainerState(this, id);
    }

    /** The log of a managed app's container, oldest line first (see `container/containerControl.ts`). */
    public getLogs(id: string, query: IAppLogsQuery): Promise<Array<IAppLogLine>> {
        return getAppLogs(this, id, query);
    }


    /**
     * Add an app the core will manage: fetch its package and write down what it says it is.
     *
     * The flow itself is in `container/provisioning.ts`; nothing of the app runs during it.
     */
    public addManagedApp(input: { image: string; name?: string; pullSource?: string }): { provisioningId: string; alias: string } {
        return this._provisioning.add(input);
    }

    /** The polled view of a managed-app add — see {@link addManagedApp}. */
    public getProvisioning(id: string): Promise<IProvisionView | undefined> {
        return this._provisioning.view(id);
    }

    /** Drop a provisioning that failed, and the app record if one was written. */
    public removeProvisioning(id: string): Promise<void> {
        return this._provisioning.remove(id);
    }

    /** Test seam — await a provisioning's background job to completion. */
    public awaitProvisioning(id: string): Promise<void> {
        return this._provisioning.awaitJob(id);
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
     * The instance document of an app by its hid — derived from the app's (appOwnedHid), so it is
     * computed over the apps as they are now on every call: no map to fall behind a registration,
     * an install, an update or a removal. Built through AppInstanceSchema from the record in memory,
     * exactly what persistApp writes. Server code only (`Resolver.resolveServer`): it names where an
     * app runs.
     */
    public getAppInstanceByHid(hid: string): AppInstance | undefined {
        const id = String(hid);
        const app = this._apps.find((entry) => appOwnedHid('AppInstance', entry._hid.toString()) === id);
        return app ? new AppInstanceSchema().build(splitAppRecord(app.values).instance) : undefined;
    }


    /**
     * The settings document of an app by its hid — derived from the app's (appOwnedHid), matched
     * over the apps as they are now on every call — read through the app's settings schema like
     * the app reads it (AppSettingsService.read). Server code only (`Resolver.resolveServer`): it
     * holds what an admin entered.
     */
    public async getAppSettingsByHid(hid: string): Promise<AppSettings | undefined> {
        const id = String(hid);
        const app = this._apps.find((entry) => appOwnedHid('AppSettings', entry._hid.toString()) === id);
        return app ? AppSettingsService.getInstance().read(app) : undefined;
    }


    /**
     * The app's own endpoints: its tasks and its liveness. Both live in `process/`, because they
     * are the only things here that talk to the running process rather than to its record.
     */
    public getTaskStatus(id: string, taskName: string): Promise<IAppTaskResponse<unknown>> {
        return getTaskStatus(this, id, taskName);
    }

    /** Start one of the app's tasks — see {@link getTaskStatus}. */
    public startTask(id: string, taskName: string): Promise<IAppTaskResponse<unknown>> {
        return startTask(this, id, taskName);
    }

    /** Ping the app's auto-registered health endpoint — see {@link getTaskStatus}. */
    public checkHealth(id: string): Promise<IAppHealthStatus> {
        return checkHealth(this, id);
    }
}

// Singleton export
export default AppService;
