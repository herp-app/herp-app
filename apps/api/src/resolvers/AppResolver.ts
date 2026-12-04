import type { IApp } from '../system/apps/model/App.js';
import type App from '../system/apps/model/App.js';
import LabelService from "../system/labels/LabelService.js";
import type { IMarketplaceList } from 'herp-types';
import type { IAppCapabilities, IAppDocs, IAppFeatureActivation, IAppLogLine, IAppOwnSettings, IAppPaletteEntry, IAppPublishedPort, IAppReviewData, IAppSettingsUpdate, IAppUpdateOptions } from 'herp-types';
import type { IAppLogsQuery } from '../system/apps/container/containerControl.js';
import type { IAppSettingsViewData } from '../system/apps/settings/AppSettingsService.js';
import type { RequestCredential } from '../system/user/UserService.js';
import type { ISchema } from '../system/schemas/ISchema.js';
import type { IListResponse, IListSort } from '../system/utils/query/IQuery.js';
import type { IFilter } from '../system/filters/Filter.js';
import PermissionService from '../system/permissions/PermissionService.js';
import User from '../system/user/User.js';
import _ from 'lodash';
import AppSchema from '../system/apps/model/AppSchema.js';
import AppService, { type IAppInstallOptions } from '../system/apps/AppService.js';
import MarketplaceService, { canInstallApps, matchMarketplaceApps } from '../system/apps/marketplace/MarketplaceService.js';
import { getContainerRuntimeConfig } from '../serverconfig/index.js';
import FilterService from '../system/filters/FilterService.js';
import { populateSchemaWidgets } from '../system/schemas/SchemaUtils.js';
import SchemaService from '../system/schemas/SchemaService.js';
import type SharedDocumentUser from '../system/sharedDocument/SharedDocumentUser.js';
import type { AppInstallDocument } from '../system/apps/live/AppInstallDocument.js';
import AppInstallDocumentService from '../system/apps/live/AppInstallDocument.js';
import NotFoundError from '../system/systemLogMessages/NotFoundError.js';
import UserService from '../system/user/UserService.js';
import { appUserEmail } from '../system/apps/model/appUser.js';

/**
 * @file Resolver of apps: lists and reads installed apps and their readme and documentation,
 * registers, installs (with the choice of optional sidecars and of features), updates (with a choice
 * of features), switches on features later, and removes them, and steers
 * their managed containers, ports, sidecar choices and tasks, behind the app permissions. What a
 * user reads, its `_label` included, goes through the user's read mask. The app settings
 * (`getSettings`/`setSettings`) sit behind the registered right App settings, and an app reads its
 * own settings (`getOwnSettings`, an identity check on its own api key), its secret settings in
 * plain text. People only ever see the status of a secret setting. The single read carries
 * `_can`, which tells the viewer whether they hold App settings and App logs. The container log of
 * an app (`getLogs`) sits behind App logs. The entries apps add to the search palette
 * (`getPaletteEntries`) reach a user for the installed apps they may read under List apps.
 * Routes only call these.
 */

const permissionRead = PermissionService.getInstance().createPermission({
    label: 'List apps',
    type: "allow",
    schema: `App`,
    actions: ['read'],
});

const permissionInstall = PermissionService.getInstance().createPermission({
    label: 'Register/Install an app',
    type: "allow",
    schema: `App`,
    actions: ['install'],
});

const permissionTasks = PermissionService.getInstance().createPermission({
    label: 'Run a task of an app',
    type: "allow",
    schema: `App`,
    actions: ['task'],
});

/**
 * Read and save the settings of an app. A registered right, seeded on no role: an administrator
 * holds it through the administrator grant and hands it out by hand.
 */
const permissionSettings = PermissionService.getInstance().createPermission({
    label: 'Manage the settings of an app',
    type: "allow",
    schema: `App`,
    actions: ['settings'],
});

/**
 * Read the container log of an app (`getLogs`). A registered right, seeded on no role. The single
 * read also tells the viewer whether they hold it (`_can.logs`).
 */
const permissionLogs = PermissionService.getInstance().createPermission({
    label: 'Read the container log of an app',
    type: "allow",
    schema: `App`,
    actions: ['logs'],
});

/** Why a request was refused as not coming from an installed app itself — the route maps each to a status. */
export type OwnSettingsRefusal =
    /** Not an api key — a person's session, however privileged, is not the app. */
    | 'credential'
    /** The key does not belong to an app's own user. */
    | 'identity'
    /** The app is not installed — its key should not even exist any more. */
    | 'notInstalled';


/**
 * Service singleton to work with apps
 *
 * @class AppResolver
 */
class AppResolver {
    private static instance: AppResolver;

    /**
     * Creates an instance of AppResolver.
     * @memberof AppResolver
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionRead);
        permissionService.register(permissionInstall);
        permissionService.register(permissionSettings);
        permissionService.register(permissionLogs);
    }

    public static getInstance(): AppResolver {
        if (!AppResolver.instance) {
            AppResolver.instance = new AppResolver();
        }

        return AppResolver.instance;
    }

    /**
     * Returns all registered apps with permission check
     *
     * @param {User} user
     * @return {*}  {Promise<Array<IApp>>}
     * @memberof AppResolver
     */
    public async getApps(args: {
        user: User;
        filter?: IFilter<IApp>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
        q?: string;
    }): Promise<IListResponse<Partial<IApp>>> {
        const { user, limit, skip, sort, q } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("app");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            _hid: "",
            fields: {
                deleted: {$ne: true},
                ...args.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        const apps = AppService.getInstance().getApps({ filter, limit, sort, skip, q });

        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(apps.data), apps.data, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: apps.length,
        };
    }

    /**
     * Returns a specific App by id for api endpoints
     * This considers the Permission and later filter selection. The app carries `_can`: whether the
     * viewer may open its settings and read its container log.
     *
     * @param {User} user
     * @return {*}  {Promise<App>}
     * @memberof AppResolver
     */
    public async getAppById(id: string, user: User): Promise<(Partial<IApp> & { _can: IAppCapabilities }) | undefined> {
        const roles = await user.getRoles();
        const permissionService = PermissionService.getInstance();

        // check general read permission
        const permissionReadChecker = permissionService.checkPermission(permissionRead, roles);

        const app = AppService.getInstance().getAppById(id);
        if (!app) {
            return undefined;
        }

        const read = await LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(app), app, (values) => permissionReadChecker.applyPermissionOnContent(values));
        // hasAccess() leaves a denied check undefined, so compare with true for a plain boolean.
        const capabilities: IAppCapabilities = {
            settings: permissionService.permission(permissionSettings, roles).hasAccess() === true,
            logs: permissionService.permission(permissionLogs, roles).hasAccess() === true,
        };
        return { ...read, _can: capabilities };
    }

    /**
     * The entries the installed apps add to the search palette (with their command and weight, if any), for the apps this user may read
     * under List apps (a read right filtered to some apps shows only theirs). Each comes with the url
     * of its panel bundle. Without List apps the list is empty instead of refused: the palette asks
     * for every user and then simply lists no app entry.
     */
    public async getPaletteEntries(user: User): Promise<IListResponse<IAppPaletteEntry>> {
        const roles = await user.getRoles();
        const reader = PermissionService.getInstance().permission(permissionRead, roles);
        if (reader.hasAccess() !== true) {
            return { data: [], length: 0 };
        }
        const service = AppService.getInstance();
        const entries = service.getApps().data
            .filter((app) => app.installed === true && app.values.deleted !== true && reader.hasAccessStrict(app))
            .flatMap((app) => (app.endpoints ?? []).flatMap((endpoint): IAppPaletteEntry[] => {
                const entry = endpoint.paletteEntry;
                if (!entry) {
                    return [];
                }
                const appHid = app._hid.toString();
                return [{
                    id: `${appHid}/${entry.name}`,
                    app: appHid,
                    appName: app.name,
                    name: entry.name,
                    label: entry.label,
                    ...(entry.description ? { description: entry.description } : {}),
                    ...(entry.icon ? { icon: entry.icon } : {}),
                    url: service.uiUrlOf(app, entry.entry),
                    ...(entry.export ? { export: entry.export } : {}),
                    ...(entry.command ? { command: entry.command } : {}),
                    ...(typeof entry.weight === 'number' ? { weight: entry.weight } : {}),
                }];
            }));
        return { data: entries, length: entries.length };
    }

    /**
     * register a new app in the system with permission check
     *
     * @param {IApp} appConfiguration
     * @param {User} signedBy the user whose api key signed the registration, if a valid one did
     * @memberof AppResolver
     */
    public async registerApp(appConfiguration: IApp, signedBy?: User): Promise<Pick<IApp, '_hid' | 'type' | 'name' | 'bundle' | 'label' | 'version' | 'installed'>> {
        const registeredApp = await AppService.getInstance().registerApp(appConfiguration, signedBy?.email);
        // The answer goes to whoever called — the route takes no credentials. So it says which
        // record the registration landed on, and nothing of what the core or the operator keep
        // there: no host, image or consent. (The SDK reads none of the answer.)
        const values = registeredApp.values;
        return {
            _hid: values._hid,
            type: values.type,
            name: values.name,
            bundle: values.bundle,
            label: values.label,
            version: values.version,
            installed: Boolean(values.installed),
        };
    }

    /**
     * Join the live document of an app's installation.
     *
     * Gated by the install permission — whoever may start one may watch it, including one started
     * by someone else, which is the point: a second administrator opening the page sees that an
     * installation is already under way instead of triggering a second.
     *
     * Creating the instance before seeding it is deliberate. The reverse order has a gap in which
     * the installation's publish is still a no-op while the read already returned the older state,
     * and a run finishing in that gap would leave the document stale forever.
     */
    public async joinInstallDocument(user: User, appHid: string): Promise<{ room: AppInstallDocument; userDoc: SharedDocumentUser }> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        const app = AppInstallDocumentService.getInstance();
        const room = app.getOrCreate(appHid);

        // Seeds an observer joining while a run is going on, and one joining long after it ended —
        // the last run is kept precisely so a failure stays readable.
        const run = app.getRun(appHid);
        if (run) {
            room.setInitialDocument(JSON.parse(JSON.stringify(run)));
        }

        const userDoc = await room.join(user);
        return { room, userDoc };
    }


    /**
     * returns all information's of an installation process with permission check
     *
     * @param {string} id
     * @param {User} user
     * @param chosen the features to switch on, as Feature hids. Left out, the features on by default.
     * @return {*}
     * @memberof AppResolver
     */
    public async getInstallInfos(id: string, user: User, chosen?: Array<string>) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().getInstallInfo(id, chosen);
    }

    /**
     * What a pending update would apply, with permission check.
     *
     * Same gate as installing: whoever may install may update, and both are the moment the operator
     * sees what an app brings before agreeing to it. `chosen` names the features to switch on with
     * the update.
     */
    public async getUpdateInfos(id: string, user: User, chosen?: Array<string>) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().getUpdateInfo(id, chosen);
    }

    /**
     * What switching on features of an installed app would apply, for the review before the
     * activation. Same gate as installing: switching on a feature delivers configuration the
     * install consent already covers.
     */
    public async getFeatureInfos(id: string, user: User, chosen?: Array<string>): Promise<IAppReviewData> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().getFeatureInfo(id, chosen);
    }

    /**
     * Switches on features of an installed app, with permission check. Same gate as installing.
     */
    public async activateFeatures(id: string, user: User, features: Array<string>): Promise<IAppFeatureActivation> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().activateFeatures(id, features);
    }


    /**
     * Pending updates across all installed apps — the list's badge feed. Read-only.
     */
    public async getPendingUpdates(user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        return await AppService.getInstance().getPendingUpdates();
    }

    /**
     * Whether a newer version is waiting, without arming anything.
     *
     * Deliberately separate from {@link getUpdateInfos}: that one reads the whole package and
     * records the operator's consent to it, which is far too much for a page that only wants to
     * know whether to offer an update at all.
     */
    public async getPendingUpdate(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        const pending = await AppService.getInstance().getPendingUpdate(id);
        return pending ?? { pending: false };
    }


    /**
     * Fetch the app's image again and report what came with it.
     *
     * Needs the install permission although it changes nothing about the app: it pulls, and
     * pulling is reaching out to a registry with this instance's credentials. Reading whether an
     * update exists afterwards is free — the answer sits in the image on disk.
     *
     * `{ pending: false }` is the answer to "is there anything new?" being no. Worth saying out loud
     * rather than showing an empty dialog that looks like nothing happened.
     */
    public async checkForUpdate(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        const pending = await AppService.getInstance().checkForUpdate(id);
        return pending ?? { pending: false };
    }


    /**
     * applies a pending update with permission check. `options.features` switches features on with
     * the update; the same install right covers it.
     */
    public async updateApp(id: string, user: User, options?: IAppUpdateOptions) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().updateApp(id, options);
    }


    /**
     * installs a registered app with permission check. `options` carries the choice of optional
     * sidecars; the same install right covers it.
     *
     * @param {string} id
     * @param {User} user
     * @return {*} 
     * @memberof AppResolver
     */
    public async installApp(id: string, user: User, options?: IAppInstallOptions) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().installApp(id, options);
    }


    /**
     * The apps of the marketplace, each with the app record of the same name or image that the
     * user can read, and whether this herp can install them (it needs a container runtime).
     * Reading the catalog needs the read permission of apps; adding one of them needs the install
     * permission, checked by the add.
     *
     * @throws AppError `noConnection` when herp.app does not answer and no copy of the catalog is there.
     */
    public async getMarketplace(user: User): Promise<IMarketplaceList> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        const catalog = await MarketplaceService.getInstance().getCatalog();
        const apps = await this.getApps({ user });
        const data = matchMarketplaceApps(catalog, apps.data);
        return { data, length: data.length, canInstall: canInstallApps(getContainerRuntimeConfig().provider) };
    }

    /**
     * Add a core-managed app (pull image + run container). Provisioning is an install-tier
     * operation, so it is gated by the install permission.
     *
     * @param input image reference, unique network name, optional pull source
     * @param {User} user
     * @memberof AppResolver
     */
    public async addManagedApp(input: { image: string; name?: string; pullSource?: string }, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().addManagedApp(input);
    }

    /**
     * The polled provisioning view of a managed-app add (ordered steps + logs). The add dialog
     * polls this; gated like provisioning.
     *
     * @param {string} provisioningId
     * @param {User} user
     * @memberof AppResolver
     */
    public async getProvisioning(provisioningId: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().getProvisioning(provisioningId);
    }

    /**
     * Remove a provisioning's container (cleanup after a failed/timed-out add).
     *
     * @param {string} provisioningId
     * @param {User} user
     * @memberof AppResolver
     */
    public async removeProvisioning(provisioningId: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        await AppService.getInstance().removeProvisioning(provisioningId);
        return { removed: true };
    }

    /**
     * Start a managed app's container — operational control, gated like running a task.
     *
     * @param {string} id
     * @param {User} user
     * @memberof AppResolver
     */
    public async startApp(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionTasks, roles);

        return (await AppService.getInstance().startApp(id)).cloneValues();
    }

    /**
     * Stop a managed app's container.
     *
     * @param {string} id
     * @param {User} user
     * @memberof AppResolver
     */
    public async stopApp(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionTasks, roles);

        return (await AppService.getInstance().stopApp(id)).cloneValues();
    }

    /**
     * Restart a managed app's container.
     *
     * @param {string} id
     * @param {User} user
     * @memberof AppResolver
     */
    public async restartApp(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionTasks, roles);

        return (await AppService.getInstance().restartApp(id)).cloneValues();
    }

    /**
     * Recreate a managed app's container from the image as it is on this host.
     *
     * Install-level, not task-level: unlike a restart this brings whatever the tag holds *now* to
     * execution, which is the same trust decision installing is.
     */
    public async redeployApp(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().redeployApp(id);
    }

    /**
     * What the app asks to have reachable from outside, and what is published for it today.
     *
     * Read-level: it says what the image declares and what this host does about it, and opens
     * nothing — the same permission that lets an operator look at an app at all.
     */
    public async getPorts(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        const service = AppService.getInstance();
        return {
            ingress: await service.getIngress(id),
            published: service.getAppById(id)?.values.publishedPorts ?? [],
        };
    }

    /**
     * Decide which of an app's ports are published on the docker host, where and on which interface.
     *
     * Install-level: opening a port on the host is the same class of decision as installing the
     * app that asked for it — and the operator is the only one who may make it.
     */
    public async setPorts(id: string, ports: Array<IAppPublishedPort>, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return (await AppService.getInstance().setPublishedPorts(id, ports)).cloneValues();
    }

    /**
     * Move an app's public api to another prefix, or take it away with `null`.
     *
     * Install-level like the ports: where the internet reaches an app is the operator's decision.
     */
    public async setPublicApiPrefix(id: string, prefix: string | null, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return (await AppService.getInstance().setPublicApiPrefix(id, prefix)).cloneValues();
    }

    /**
     * Change which optional sidecars run on this installation. Applied at the next redeploy.
     *
     * Install-level like the ports: which helper containers run next to an app, maybe with a
     * published port, is the operator's decision.
     */
    public async setSidecarChoices(id: string, choices: Record<string, boolean>, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return (await AppService.getInstance().setSidecarChoices(id, choices)).cloneValues();
    }

    /**
     * Re-apply the delivered configuration under the consent on record — drift repair.
     */
    public async reapplyConfiguration(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().reapplyConfiguration(id);
    }

    /**
     * Uninstall an app — the installation backwards; data and configuration stay.
     *
     * Same gate as installing: granting and revoking an app's access are the same decision.
     */
    public async uninstallApp(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await AppService.getInstance().uninstallApp(id);
    }

    /**
     * Remove a not-installed app's record from the list.
     */
    public async removeApp(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        await AppService.getInstance().removeApp(id);
        return { removed: true };
    }

    /**
     * Live docker state of a managed app's container — a read-level poll for the manage page.
     *
     * @param {string} id
     * @param {User} user
     * @memberof AppResolver
     */
    public async getContainerState(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        return await AppService.getInstance().getContainerState(id);
    }

    /**
     * The readme, the documentation and the release note of the running version of an app, for
     * its page. A read like the app itself, so it needs App read. An unknown app is a 404.
     */
    public async getDocs(id: string, user: User): Promise<IAppDocs> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);
        this._requireApp(id);

        return await AppService.getInstance().getAppDocs(id);
    }

    /**
     * Checks the status of a specific task of an app
     *
     * @param {string} id
     * @param {User} user
     * @return {*}
     * @memberof AppResolver
     */
    public async getTaskStatus(id: string, taskName: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionTasks, roles);

        return await AppService.getInstance().getTaskStatus(id, taskName);
    }


    /**
     * On-demand liveness probe of a registered app. A read-level
     * operation — it only pings the app's /health and reports back.
     *
     * @param {string} id
     * @param {User} user
     * @memberof AppResolver
     */
    public async checkHealth(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        return await AppService.getInstance().checkHealth(id);
    }


    /**
     * Checks the status of a specific task of an app
     *
     * @param {string} id
     * @param {User} user
     * @return {*} 
     * @memberof AppResolver
     */
    public async startTask(id: string, taskName: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionTasks, roles);

        return await AppService.getInstance().startTask(id, taskName);
    }
    

    /**
     * An app's settings as the admin form reads them: the schema to render (widgets populated) and
     * the values to start from — the stored ones as stored, with the path and rule they break, when
     * they do not fit the schema. Needs App settings.
     */
    public async getSettings(id: string, user: User): Promise<IAppSettingsViewData> {
        await this._assertSettings(user);
        this._requireApp(id);
        return AppService.getInstance().getSettings(id);
    }

    /**
     * Save an app's settings — the whole document; the last write wins. Needs App settings. The
     * user is named in the audit of the secret settings the save sets or clears.
     */
    public async setSettings(id: string, update: IAppSettingsUpdate, user: User): Promise<IAppSettingsViewData> {
        await this._assertSettings(user);
        this._requireApp(id);
        return AppService.getInstance().setSettings(id, update, user._hid.toString());
    }

    /**
     * The container log of an app the core runs, oldest line first, as a list answer. Needs App
     * logs. An unknown app is a 404, an app without a container is refused by the app service.
     */
    public async getLogs(id: string, query: IAppLogsQuery, user: User): Promise<IListResponse<IAppLogLine>> {
        PermissionService.getInstance().checkPermission(permissionLogs, await user.getRoles());
        this._requireApp(id);
        const data = await AppService.getInstance().getLogs(id, query);
        return { data, length: data.length };
    }

    /**
     * What an app reads about its own settings — and only its own, its secret settings in plain
     * text. The caller is checked by {@link appOfCaller}.
     */
    public async getOwnSettings(user: User | undefined, credential: RequestCredential | undefined): Promise<IAppOwnSettings | { refused: OwnSettingsRefusal }> {
        const caller = await this.appOfCaller(user, credential);
        if ('refused' in caller) {
            return caller;
        }
        return AppService.getInstance().getOwnSettings(caller.app);
    }

    /**
     * The installed app a request comes from, for what only the app itself may read (its settings,
     * the secrets of its records).
     *
     * No role permission is involved: this is an identity check. The caller has to be an app's
     * own user — the one user under `<name>@herp.app`, user type `app`, exactly as the installation
     * created and looks it up — authenticated by that user's api key, and the app has to be
     * installed. Anyone allowed to create users could create another app-typed user under that
     * address (or the same one in other letters) and mint it a key; that user is not the app. A
     * person's session never qualifies, an administrator's neither. Refusals come back as a reason
     * for the route to map, never as an exception.
     */
    public async appOfCaller(user: User | undefined, credential: RequestCredential | undefined): Promise<{ app: App } | { refused: OwnSettingsRefusal }> {
        if (credential?.kind !== 'apiKey') {
            return { refused: 'credential' };
        }
        const userTypes = user?.values.userType;
        if (!user || !Array.isArray(userTypes) || !userTypes.includes('app')) {
            return { refused: 'identity' };
        }
        const app = AppService.getInstance().findAppOfUserEmail(String(user.email ?? ''));
        if (!app) {
            return { refused: 'identity' };
        }
        // The app's user is the one the installation's exact lookup finds — none when the address
        // is held twice, which the installation refuses too.
        const appUser = await UserService.getInstance().getUserByEmail(appUserEmail(app.name)).catch(() => undefined);
        if (!appUser || appUser._hid.toString() !== user._hid.toString()) {
            return { refused: 'identity' };
        }
        if (!app.values.installed) {
            return { refused: 'notInstalled' };
        }
        return { app };
    }

    /** The right App settings. An administrator holds it, an app acting for a user never does. */
    private async _assertSettings(user: User): Promise<void> {
        PermissionService.getInstance().checkPermission(permissionSettings, await user.getRoles());
    }

    /** An unknown app is a 404, not a failed operation. */
    private _requireApp(id: string): void {
        if (!AppService.getInstance().getAppById(id)) {
            throw new NotFoundError({ message: `There is no app ${id}.` });
        }
    }

    /**
     * Returns the schema of an app
     * @param user 
     * @returns 
     */
    public async getAppSchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const schema = new AppSchema();
        const filterFormSchema = FilterService.getInstance().getFilterFormSchema(schema).getDefinition();

        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
            filterSchema: await populateSchemaWidgets(filterFormSchema),
        };
    }
}

export default AppResolver;
