import type { IApp } from './model/App.js';
import type { IListResponse } from '../utils/query/IQuery.js';
import type { IAppDocs, IAppLogLine, IAppTaskResponse, IAppHealthStatus, IAppIngressPort, IAppPublishedPort, IAppOwnSettings, IAppSettingsUpdate, IAppInstallOptions, IAppReviewData, IAppUpdateOptions, IAppFeatureActivation } from 'herp-types';
import type App from './model/App.js';
import type { AppInstance } from './model/AppInstanceSchema.js';
import type { IInstallationRead } from './package/installationSource.js';
import type { IAppLogsQuery } from './container/containerControl.js';
import type { IContainerRuntime } from './runtime/ContainerRuntime.js';
import type { AppSettings } from './settings/AppSettingsSchema.js';
import AppRegistry, { type AppRecordPatch, type IAppListQuery } from './AppRegistry.js';
import AppRunLock from './AppRunLock.js';
import MigrationService from '../migrations/MigrationService.js';
import { consoleWarn } from '../utils/helper.js';
import { errorMessage } from '../utils/errorMessage.js';
import { appSafeName } from 'herp-types/utils';
import { readFromEndpoint, readFromImage } from './package/installationSource.js';
import { getIngress, setPublishedPorts } from './ingress/publishedPorts.js';
import { setPublicApiPrefix } from './ingress/publicApiPrefix.js';
import { setSidecarChoices } from './sidecars/sidecars.js';
import { appAlias } from './container/runContainer.js';
import { appCandidateContainerName } from './container/containerNames.js';
import { removeOwnContainerByName } from './container/ownContainers.js';
import { getAppLogs, getContainerState, restartApp, startApp, stopApp } from './container/containerControl.js';
import { redeployApp } from './container/redeploy.js';
import AppProvisioning, { type IProvisionView } from './provisioning/provisioning.js';
import { performInstall } from './install/performInstall.js';
import { performUninstall, removeApp } from './install/performUninstall.js';
import { getInstallInfo } from './install/installInfo.js';
import { performUpdate } from './update/performUpdate.js';
import { getUpdateInfo } from './update/updateInfo.js';
import { checkAllForUpdates, checkForUpdate, getPendingUpdate, getPendingUpdates, packagedVersion } from './update/pendingUpdates.js';
import PendingUpdatesState from './update/PendingUpdatesState.js';
import { reconcileApps, seedLocalVersions } from './registration/reconcile.js';
import { registerApp } from './registration/registerApp.js';
import { getAppDocs } from './package/appDocs.js';
import { ensureAllIconsPresent, ensureIconPresent } from './package/ensureAppIcon.js';
import AppSettingsService, { type IAppSettingsViewData } from './settings/AppSettingsService.js';
import { reapplyConfiguration } from './configuration/reapplyConfiguration.js';
import { activateFeatures, getFeatureInfo } from './configuration/activateFeatures.js';
import { getTaskStatus, startTask } from './process/appTasks.js';
import { checkHealth } from './process/appHealth.js';
import ContainerRuntimeService from './runtime/ContainerRuntimeService.js';
import { getContainerRuntimeConfig } from '../../serverconfig/index.js';

/**
 * @file The one entry to everything about apps. Resolvers call the named operations of this
 * service (install, update, start, settings, …). The service itself holds little logic: each
 * operation lives in its own folder, and the service passes itself to it.
 *
 * What the service owns:
 * - the list of app records (`AppRegistry.ts`)
 * - the run lock, so one install, update or container action runs per app (`AppRunLock.ts`). A run
 *   that switches on features of other apps holds their locks too while it reads and applies them
 * - small state that lives as long as the list: when an app last registered, the cache of pending
 *   updates, the cache of app docs and the adds of managed apps that are in flight
 *
 * The class has two parts. The first part is for resolvers. The second part is marked
 * `@internal`: these methods are for the flows inside `system/apps`, which need the list, the
 * runtime and the lock. Nothing outside this folder should call them.
 *
 * The choice of features passes through here: the install and update reviews and runs take
 * it, and the later activation of features has its own review and run.
 *
 * Read `README.md` in this folder for the map of the subfolders.
 */

export type { AppRecordPatch } from './AppRegistry.js';
export type { IAppInstallation } from './package/consent.js';

/** What the operator decides at an install, next to the consent. It lives in herp-types. */
export type { IAppInstallOptions } from 'herp-types';

/** How often the core looks for new versions of managed apps, when the configuration names no time. */
const DEFAULT_UPDATE_CHECK_INTERVAL_MS = 3_600_000;

class AppService {
    private static instance: AppService;

    private _registry = new AppRegistry();
    private _runLock = new AppRunLock();

    /** The adds of managed apps that are in flight (pull the image, read it, write the record). */
    private _provisioning = new AppProvisioning(this);

    /** When each app last registered itself. The gate of an update compares against it. */
    private _registrationTimes: Map<string, number> = new Map();

    /** The timer of the hourly look for new versions, when it is switched on. */
    private _updateCheckTimer?: ReturnType<typeof setInterval>;

    /** The reconcile that boot started in the background, so tests and callers can wait for it. */
    private _reconcileJob: Promise<void> | undefined;

    /** @internal What the core remembers about pending updates (see `update/pendingUpdates.ts`). */
    public readonly pendingUpdateState = new PendingUpdatesState();

    /**
     * @internal The readme, documentation and release note of an app, by the id of the image they
     * are read from. The content of an image id never changes, so an entry is never outdated. It
     * holds the promise, so requests at the same time share one read (see `package/appDocs.ts`).
     */
    public readonly docsCache: Map<string, Promise<IAppDocs>> = new Map();

    public static getInstance(): AppService {
        if (!AppService.instance) {
            AppService.instance = new AppService();
        }

        return AppService.instance;
    }

    /** Loads the apps at boot, cleans up after a core that died mid-update and starts the hourly update check. */
    public async init() {
        await this._registry.load();

        // A core that died while an update waited for its candidate leaves a "<alias>-next"
        // container running, and it keeps registering a version that is not installed. Nobody else
        // removes it, so it is removed here. A failure is ignored.
        if (this.containerRuntime.available) {
            for (const app of this._registry.all) {
                if (app.values.managed) {
                    await removeOwnContainerByName(this.containerRuntime, appCandidateContainerName(appAlias(app))).catch(() => undefined);
                }
            }
        }

        // Installs from before the version marker of this host existed get the marker from the
        // record (see `registration/reconcile.ts`).
        await seedLocalVersions(this);

        this._startUpdateCheckTimer();
    }

    /**
     * Starts the hourly look for new versions: one registry request per app, and a pull only for
     * an image that changed. Without it a managed app learns about a newer version only when the
     * operator asks by hand. `updateCheckIntervalMs: 0` switches it off.
     */
    private _startUpdateCheckTimer(): void {
        const interval = Number(getContainerRuntimeConfig().updateCheckIntervalMs ?? DEFAULT_UPDATE_CHECK_INTERVAL_MS);
        if (this._updateCheckTimer) {
            clearInterval(this._updateCheckTimer);
            this._updateCheckTimer = undefined;
        }
        if (interval > 0 && this.containerRuntime.available) {
            this._updateCheckTimer = setInterval(() => {
                void this.checkAllForUpdates();
            }, interval);
            // The timer must never keep the process alive.
            this._updateCheckTimer.unref?.();
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Reading apps
    // ---------------------------------------------------------------------------------------------

    /** The registered apps: all of them, or filtered, searched, sorted and paged. */
    public getApps(args?: IAppListQuery): IListResponse<App> {
        return this._registry.list(args);
    }

    /** The app with this hid, or undefined. */
    public getAppById(id: string): App | undefined {
        return this._registry.find(id);
    }

    /** The app a user is the app user of, found by its address (see `AppRegistry.findByUserEmail`). */
    public findAppOfUserEmail(email: string): App | undefined {
        return this._registry.findByUserEmail(email);
    }

    /**
     * The instance document of an app by the hid of the instance. Server code only
     * (`Resolver.resolveServer`): it names where an app runs.
     */
    public getAppInstanceByHid(hid: string): AppInstance | undefined {
        return this._registry.findInstance(hid);
    }

    /**
     * The settings document of an app by the hid of the settings, read through the settings schema
     * of the app. Server code only (`Resolver.resolveServer`): it holds what an admin entered.
     */
    public async getAppSettingsByHid(hid: string): Promise<AppSettings | undefined> {
        const app = this._registry.findByOwnedHid('AppSettings', hid);
        return app ? AppSettingsService.getInstance().read(app) : undefined;
    }

    /** The readme, the documentation and the release note of the running version (see `package/appDocs.ts`). */
    public getAppDocs(id: string): Promise<IAppDocs> {
        return getAppDocs(this, id);
    }

    // ---------------------------------------------------------------------------------------------
    // Registration and boot reconcile (registration/)
    // ---------------------------------------------------------------------------------------------

    /**
     * An app reports itself. It does so on every start, through the registration endpoint. What a
     * registration may change is written in `registration/registerApp.ts`.
     */
    public async registerApp(appConfiguration: IApp, signedBy?: string): Promise<App> {
        const app = await registerApp(this, appConfiguration, signedBy);
        if (!app.values.installed || app.values.managed) {
            return app;
        }
        // An installed external app is reachable now, so a missing icon can come back from it.
        // While any run holds the app this is skipped, and the next registration or boot repairs it.
        const id = app._hid.toString();
        await this.exclusively(id, () => ensureIconPresent(this, id)).catch(() => undefined);
        return this.requireAppById(id);
    }

    /**
     * Starts the work of the boot without waiting for it: first every app gets a missing icon back
     * (see `package/ensureAppIcon.ts`), then the managed apps are reconciled. It never throws: a
     * failure is a log line per app.
     */
    public reconcileInBackground(): void {
        this._reconcileJob = ensureAllIconsPresent(this)
            .then(() => this.reconcileApps())
            .catch(() => undefined);
    }

    /** Brings every managed app to what its deployed record says (see `registration/reconcile.ts`). */
    public reconcileApps(): Promise<void> {
        return reconcileApps(this);
    }

    /** Waits for the reconcile that boot started, if there is one. */
    public awaitReconcile(): Promise<void> {
        return this._reconcileJob ?? Promise.resolve();
    }

    // ---------------------------------------------------------------------------------------------
    // Adding a managed app (provisioning/)
    // ---------------------------------------------------------------------------------------------

    /** Adds an app the core will run: pulls its image and writes down what it says it is. Nothing of the app runs yet. */
    public addManagedApp(input: { image: string; name?: string; pullSource?: string }): { provisioningId: string; alias: string } {
        return this._provisioning.add(input);
    }

    /** The state of an add, for the dialog that polls it. */
    public getProvisioning(id: string): Promise<IProvisionView | undefined> {
        return this._provisioning.view(id);
    }

    /** Drops an add that failed, and the app record if one was written. */
    public removeProvisioning(id: string): Promise<void> {
        return this._provisioning.remove(id);
    }

    /** For tests: waits until the background job of an add is done. */
    public awaitProvisioning(id: string): Promise<void> {
        return this._provisioning.awaitJob(id);
    }

    // ---------------------------------------------------------------------------------------------
    // Install and uninstall (install/, configuration/)
    // ---------------------------------------------------------------------------------------------

    /**
     * What an install of this app would apply, with the features `chosen` (a list of Feature hids;
     * left out, the features on by default). Reading it stores the consent (see `install/installInfo.ts`).
     */
    public getInstallInfo(id: string, chosen?: Array<string>): Promise<IAppReviewData> {
        return getInstallInfo(this, id, chosen);
    }

    /** Installs a registered app (see `install/performInstall.ts`). */
    public async installApp(id: string, options?: IAppInstallOptions) {
        return this.exclusively(id, () => performInstall(this, id, false, options));
    }

    /**
     * Uninstalls an app: its container, its credentials and the access of its user go. The
     * delivered configuration, the data and the record stay (see `install/performUninstall.ts`).
     */
    public async uninstallApp(id: string): Promise<{ uninstalled: boolean }> {
        return this.exclusively(id, () => performUninstall(this, id));
    }

    /** Takes an app that is not installed out of the list (see `install/performUninstall.ts`). */
    public removeApp(id: string): Promise<void> {
        return this.exclusively(id, () => removeApp(this, id));
    }

    /** Applies the delivered configuration again, under the consent on the record (see `configuration/reapplyConfiguration.ts`). */
    public reapplyConfiguration(id: string): Promise<{ reapplied: boolean }> {
        return this.exclusively(id, () => reapplyConfiguration(this, id));
    }

    /**
     * What switching on the features `chosen` of an installed app would apply. It writes nothing and
     * re-arms no consent, so it takes no run lock, like the install and update reviews (see
     * `configuration/activateFeatures.ts`). The activation checks everything again under the lock.
     */
    public getFeatureInfo(id: string, chosen?: Array<string>): Promise<IAppReviewData> {
        return getFeatureInfo(this, id, chosen);
    }

    /**
     * Switches on features of an installed app, under the consent on the record, without a new
     * version and without migrations (see `configuration/activateFeatures.ts`).
     */
    public activateFeatures(id: string, features: Array<string>): Promise<IAppFeatureActivation> {
        return this.exclusively(id, () => activateFeatures(this, id, features));
    }

    // ---------------------------------------------------------------------------------------------
    // Updates (update/)
    // ---------------------------------------------------------------------------------------------

    /** Which installed apps have a newer version waiting. Reads nothing new from a registry. */
    public getPendingUpdates(): Promise<{ updates: Array<{ appHid: string; version: string }>; checkedAt: number }> {
        return getPendingUpdates(this);
    }

    /** The newer version that waits for this app, without a pull. */
    public getPendingUpdate(appHid: string): Promise<{ version: string } | undefined> {
        return getPendingUpdate(this, appHid);
    }

    /** Asks the registry of every managed app whether its image changed, and pulls the ones that did. */
    public checkAllForUpdates(): Promise<void> {
        return checkAllForUpdates(this);
    }

    /** Fetches the image of one app again and says whether it brings a newer version. */
    public checkForUpdate(appHid: string, image?: string): Promise<{ version: string } | undefined> {
        return checkForUpdate(this, appHid, image);
    }

    /**
     * What the pending update of this app would apply, with the features `chosen` switched on as
     * well. Reading it stores the consent (see `update/updateInfo.ts`).
     */
    public getUpdateInfo(id: string, chosen?: Array<string>): Promise<IAppReviewData> {
        return getUpdateInfo(this, id, chosen);
    }

    /** Applies the pending update of this app; `options.features` switches features on with it (see `update/performUpdate.ts`). */
    public async updateApp(id: string, options?: IAppUpdateOptions) {
        return this.exclusively(id, () => performUpdate(this, id, undefined, options));
    }

    // ---------------------------------------------------------------------------------------------
    // The container of a managed app (container/, sidecars/, ingress/)
    // ---------------------------------------------------------------------------------------------

    /**
     * Starts the container of a managed app and its sidecars. Like every container action it runs
     * under the lock of the app, because it writes the sidecar containers on the record.
     */
    public startApp(id: string): Promise<App> {
        return this.exclusively(id, () => startApp(this, id));
    }

    /** Stops the container of a managed app and its sidecars. */
    public stopApp(id: string): Promise<App> {
        return this.exclusively(id, () => stopApp(this, id));
    }

    /** Restarts the container of a managed app and its sidecars. */
    public restartApp(id: string): Promise<App> {
        return this.exclusively(id, () => restartApp(this, id));
    }

    /** Creates the container of a managed app again from the image on this host (see `container/redeploy.ts`). */
    public redeployApp(id: string): Promise<{ containerId: string }> {
        return this.exclusively(id, () => redeployApp(this, id));
    }

    /** The state docker reports for the container of a managed app. */
    public getContainerState(id: string): Promise<{ state: string }> {
        return getContainerState(this, id);
    }

    /** The log of the container of a managed app, oldest line first. */
    public getLogs(id: string, query: IAppLogsQuery): Promise<Array<IAppLogLine>> {
        return getAppLogs(this, id, query);
    }

    /** Changes which optional sidecars run. It takes effect at the next redeploy. */
    public setSidecarChoices(id: string, choices: Record<string, boolean>): Promise<App> {
        return this.exclusively(id, () => setSidecarChoices(this, id, choices));
    }

    /** The ports an app asks to have reachable from outside, with the answer of the operator (see `ingress/publishedPorts.ts`). */
    public getIngress(id: string): Promise<Array<IAppIngressPort>> {
        return getIngress(this, id);
    }

    /** Publishes ports of an app, or stops publishing them. */
    public setPublishedPorts(id: string, ports: Array<IAppPublishedPort>): Promise<App> {
        return setPublishedPorts(this, id, ports);
    }

    /** Moves the public api of an app to another prefix, or takes it away with `null`. */
    public setPublicApiPrefix(id: string, prefix: string | null): Promise<App> {
        return setPublicApiPrefix(this, id, prefix);
    }

    // ---------------------------------------------------------------------------------------------
    // Settings (settings/)
    // ---------------------------------------------------------------------------------------------

    /** The settings of an app as the admin form reads them. */
    public getSettings(id: string): Promise<IAppSettingsViewData> {
        return AppSettingsService.getInstance().view(this.requireAppById(id));
    }

    /** Saves the settings of an app: the whole document, checked against the schema on the record. `actor` names who saved. */
    public setSettings(id: string, update: IAppSettingsUpdate, actor: string): Promise<IAppSettingsViewData> {
        return AppSettingsService.getInstance().save(this.requireAppById(id), update, actor);
    }

    /** The settings as the app itself reads them, with secrets in plain text. Refused while they do not fit the schema. */
    public getOwnSettings(app: App): Promise<IAppOwnSettings> {
        return AppSettingsService.getInstance().ownSettings(app);
    }

    // ---------------------------------------------------------------------------------------------
    // The running process of an app (process/)
    // ---------------------------------------------------------------------------------------------

    /** The status of one task of an app. */
    public getTaskStatus(id: string, taskName: string): Promise<IAppTaskResponse<unknown>> {
        return getTaskStatus(this, id, taskName);
    }

    /** Starts one task of an app. */
    public startTask(id: string, taskName: string): Promise<IAppTaskResponse<unknown>> {
        return startTask(this, id, taskName);
    }

    /** Asks the health endpoint of an app whether it answers. */
    public checkHealth(id: string): Promise<IAppHealthStatus> {
        return checkHealth(this, id);
    }

    // ---------------------------------------------------------------------------------------------
    // For the flows inside system/apps only
    // ---------------------------------------------------------------------------------------------

    /** @internal Every app the core knows. The flows read and replace entries of this array. */
    public get allApps(): Array<App> {
        return this._registry.all;
    }

    /** @internal The app with this hid. Throws when the core does not know it. */
    public requireAppById(id: string): App {
        return this._registry.require(id);
    }

    /** @internal Changes the record of an app, in memory and on disk. */
    public writeApp(app: App, patch: AppRecordPatch): Promise<App> {
        return this._registry.write(app, patch);
    }

    /** @internal Puts a finished record in the place of the old one, in memory and on disk. */
    public replaceApp(app: App): Promise<void> {
        return this._registry.replace(app);
    }

    /** @internal Writes a record to disk. A held install mark stays off the disk. */
    public persistRecord(values: IApp): Promise<void> {
        return this._registry.persist(values);
    }

    /** @internal Puts the install mark on the record in memory only (see `AppRegistry.ts`). */
    public holdInstallMark(app: App, mark: AppRecordPatch): App {
        return this._registry.holdInstallMark(app, mark);
    }

    /** @internal Ends the hold of an install mark. With `takeBack` the record gets its old values back. */
    public releaseInstallMark(id: string, takeBack: boolean): void {
        this._registry.releaseInstallMark(id, takeBack);
    }

    /** @internal Runs the work under the lock of this app. A second run of the same app is refused. */
    public async exclusively<T>(id: string, run: () => Promise<T>): Promise<T> {
        return this._runLock.exclusively(this.requireAppById(id)._hid.toString(), run);
    }

    /**
     * @internal Takes the run lock of another app for a run of the app labelled `holder` that
     * switches on features of it (`AppRunLock.hold`), without waiting. Answers the release, or
     * undefined when the lock is held.
     */
    public holdAlso(appHid: string, holder: string): (() => void) | undefined {
        return this._runLock.hold(appHid, holder);
    }

    /** @internal Whether an install, update or other run of this app is in flight. */
    public isRunning(appHid: string): boolean {
        return this._runLock.isRunning(appHid);
    }

    /** Whether a run of any app is in flight. The core update does not start while one is. */
    public hasActiveRuns(): boolean {
        return this._runLock.hasActiveRuns();
    }

    /** @internal The container runtime this server is configured with. */
    public get containerRuntime(): IContainerRuntime {
        return ContainerRuntimeService.getInstance().runtime;
    }

    /**
     * @internal What an app would install. For a managed app it is read from the image, before
     * the container runs, so the operator decides on the package and not on something that already
     * executes. An external app can only be asked over http.
     *
     * `image` replaces the image of the record. An update review needs that: the question is what
     * the new image would install, and the record still names the old one. `options.timeout` bounds
     * the ask of an app over its endpoint; without it the read waits as long as it takes.
     */
    public async readInstallation(app: App, image?: string, options?: { timeout?: number }): Promise<IInstallationRead> {
        const reference = image ?? (app.values.managed ? String(app.values.image ?? '') : '');

        return reference
            ? readFromImage(this.containerRuntime, reference)
            : readFromEndpoint(String(app.host), Number(app.port), options);
    }

    /** @internal The version the image on this host says it has, or nothing when it cannot be read. */
    public packagedVersion(image: string): Promise<string> {
        return packagedVersion(this, image);
    }

    /**
     * @internal The version the installed configuration of an app is at. `installedVersion` holds
     * it, but an app that was installed before that field existed has none. Then the version of
     * the record is used: it is what registered, and its configuration is what was applied. This
     * value is the lower bound of the migrations of an update, so an empty one would skip every
     * migration.
     */
    public installedVersionOf(app: App): string {
        return String(app.values.installedVersion ?? app.values.version ?? '');
    }

    /**
     * The url the web loads a bundle of an app from: `entry` under the app's UI root, behind the
     * app proxy. The installed version is in the url, so after an update a browser never keeps the
     * previous bundle from its cache. Used for app widget types and for palette panels.
     */
    public uiUrlOf(app: App, entry: string): string {
        return `/apps/${appSafeName(app.name)}/ui/${entry}?v=${encodeURIComponent(this.installedVersionOf(app))}`;
    }

    /**
     * @internal Notes which version of an app this host finished, in the migration tracker. A
     * failure is only logged: this bookkeeping must never fail a run. A missed write is corrected
     * by the next finished run or at boot.
     */
    public async recordVersion(name: unknown, version: unknown): Promise<void> {
        const app = String(name ?? '');
        const value = String(version ?? '');
        if (!app || !value) {
            return;
        }
        await MigrationService.getInstance().tracker.setAppVersion(app, value).catch((e) =>
            consoleWarn(`Recording the completed version of "${app}" failed: ${errorMessage(e)}`));
    }

    /** @internal Drops the cached answer about pending updates, because something changed that decides it. */
    public forgetPendingUpdates(): void {
        this.pendingUpdateState.forget();
    }

    /** @internal Forgets the adds that produced this app, because its record goes. */
    public forgetProvisioningFor(appHid: string): void {
        this._provisioning.forgetFor(appHid);
    }

    /** @internal Notes that this app just registered. */
    public noteRegistration(appHid: string, at: number): void {
        this._registrationTimes.set(appHid, at);
    }

    /** @internal When this app last registered itself, as epoch millis. 0 when it never did. */
    public lastRegistrationAt(appHid: string): number {
        return this._registrationTimes.get(appHid) ?? 0;
    }
}

// Singleton export
export default AppService;
