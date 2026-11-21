import { existsSync } from "fs";
import { fileURLToPath } from "node:url";
import type { IMobileConnectionSettings } from "herp-types";
import nconf from "nconf";
import * as path from "path";

/**
 * @file this file initiates the nconf module that will hold configurations for the server.
 *  The order is:
 *  #1 Set values via env variables
 *  #2 Set missing values via args
 *  #3 Set all missing values with the default config file
 *  #4 Set missing values via a custom config file.
 *  Typed getters per section (e.g. `getMobileConfig`, `getMobileSessionDays`) read from it.
 */

// #1 load env
nconf.env("__");

// #2 load args
nconf.argv();

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

// #3 load default configurations
nconf.file(path.join(__dirname, `default.json`));

// #4 load configuration file based on env
const env = process.env.NODE_ENV ? process.env.NODE_ENV : "dev";
const configPath = path.join(__dirname, `../../serverconfig/config.${env}.json`);
if (existsSync(configPath)) {
    nconf.file(configPath);
}



export interface IServerConfigurations {
    port: number;
    plugins: Array<string>;
    jwtSecret: string;
    jwtAccessExpiration: number; // in seconds
    jwtRefreshExpiration: number; // in seconds
    cors?: Array<string> | string | boolean;
    routePrefix: string;
    consoleLogging: boolean;
    version?: number;
    logDir?: string;
    /** When true, the API server proxies the UI to the Vite dev server instead of
   *  serving from build/. Independent from NODE_ENV so multiple env profiles
   *  can opt in/out individually. */
    dev?: boolean;
}

export interface IAppConfigurations {
    notifications?: {
        /** Days a soft-deleted (dismissed) notification is kept before it is
         *  hard-deleted by the retention job. Default 7. */
        retentionDays?: number;
    };
    workflows?: {
        /** Days a finished workflow job (done/failed/cancelled/compensated)
         *  is kept before the retention job hard-deletes it. Default 30. */
        jobRetentionDays?: number;
    };
    versions?: {
        /** Minutes within which consecutive saves of a record by the same user
         *  collapse into one version. Per-entity `versionSquashWindowMinutes`
         *  overrides it; `0` disables squashing. Default 10. */
        squashWindowMinutes?: number;
    };
    /** Phone pairing: the connection settings the browser puts into the QR code, plus how long
     *  a paired phone's session lives. Env names are `app__mobile__ssid` and so on. */
    mobile?: IMobileConnectionSettings & {
        /** Days a paired phone's session lasts before it has to be paired again. Never sent to
         *  the browser. Default 90. */
        sessionDays?: number;
    };
}

export interface IDataConfiguration {
    main: string;
    versions?: string;
    drafts?: string;
}

export interface ISearchConfiguration {
    /** Meilisearch host URL. When empty/unset the in-memory fallback engine is used. */
    host?: string;
    /** Meilisearch API key. */
    apiKey?: string;
}

export interface IConfigurationManagement {
    path: string;
    /**
   * Whether a config-only migration — every operation an idempotent `ensure*` — is written to
   * `<bundle>/migrations/` (default off). The config ymls the same change writes already hold that
   * state, so the file only matters where structure has to reach instances without those ymls, e.g.
   * while developing an app. Migrations that change data (`rename*`, `setDefault`, `remove*`,
   * scripts) are written either way. Env: `configurationManagement__writeEnsureMigrations=true`;
   * `true`, `1`, `on` and `yes` mean on, anything else off.
   */
    writeEnsureMigrations?: boolean | string;
}

export type ContainerRuntimeProvider = "docker" | "none";

export interface IContainerRuntimeConfiguration {
    /** Which runtime drives managed app containers. `none` (default) disables
   *  container management entirely — apps then only work via self-registration,
   *  exactly as before this feature existed. */
    provider: ContainerRuntimeProvider;
    /** Docker daemon socket path (provider `docker`). */
    socketPath?: string;
    /**
   * A name for this herp instance on the docker host. Set it when several herp instances share one
   * docker daemon. Empty or missing (the default) means no namespace, and everything behaves as
   * before this key existed.
   *
   * With a namespace everything the core creates on the docker host gets the prefix `<namespace>-`:
   * the containers of the apps and their sidecars, update candidates, the network and the named
   * volumes of an app, and the two containers of a core update. Inside the networks an app still
   * answers to its alias. Each of these containers and networks also gets the label
   * `herp.instance=<namespace>`, and the core only removes a container by its name when it carries
   * that label. The folders of the apps move to `<appDataPath>/<namespace>/`.
   *
   * Only lowercase letters, digits and `-`, at most 24 characters, and it starts and ends with a
   * letter or digit. Any other value stops the start with an error.
   *
   * Give each instance its own network too, by convention `network: "<namespace>-apps"`. Do not
   * build the namespace from the cloud slug: a slug can change, a namespace must not. And do not
   * pick a namespace that starts with the namespace of another instance plus `-`.
   *
   * Setting it on an instance that already runs apps: the next deploy of an app creates its
   * containers under the new names, and the old ones go through the container ids on the record.
   * Move the app folders from `<appDataPath>/` to `<appDataPath>/<namespace>/` before that start,
   * or the apps are installed again at boot with new credentials. Data in named volumes of sidecars
   * stays in the volumes with the old names.
   */
    namespace?: string;
    /** User-defined docker network the api shares with the app containers, so
   *  the api reaches them by container name and they self-register a reachable host. */
    network?: string;
    /** Dev mode for a host-run (non-containerized) api: a host process cannot reach a container by
   *  its docker-network alias, so managed containers publish their port to the host and self-register
   *  `localhost`. Leave false/undefined in production, where the api shares the docker network and
   *  reaches containers by name. */
    hostReachable?: boolean;
    /** Host root under which each managed app's persistent config folder lives, bind-mounted into
   *  the container so credentials survive container recreation and stay editable / backup-able as
   *  plain files (like the blob store). Default `data/apps` (relative to the api cwd). */
    appDataPath?: string;
    /**
   * How the api is reached *from inside* the container network, e.g. `http://herp-api:5050`.
   *
   * Written into a managed app's configuration alongside its credentials, so its traffic stays
   * on the internal network instead of going out and back in through the public address — which is
   * what makes the firewall rules simple: apps never need to reach the outside at all.
   *
   * Left unset, the api's own container hostname is used, which docker's embedded DNS resolves
   * within a user-defined network. Set it whenever that guess would be wrong — an api behind a
   * proxy, a differently named container, a port that is not the one it serves on.
   */
    apiAddress?: string;
    /**
   * Path inside the container the app's config folder is bind-mounted to.
   *
   * Normally left unset: the path is derived from the image's own `WORKDIR`, which is where the SDK
   * reads and writes from, so neither side has to be told where the other looks. Set it only for an
   * image that keeps its configuration somewhere else than its working directory.
   */
    configMountPath?: string;
    /**
   * How long an update waits for the new version's candidate container to come up and report
   * itself before the update is declared failed (milliseconds, default 90000).
   *
   * The wait is what keeps a broken image from being swapped in: until the candidate has
   * registered, the old container keeps running and the update stays pending and retryable.
   */
    updateConfirmTimeoutMs?: number;
    /**
   * How often the core asks the registry of every installed managed app whether the image's tag
   * moved — one anonymous manifest HEAD per app, which Docker Hub does not count as a pull — and
   * pulls the images that did (milliseconds, default 3600000 — hourly). An image whose registry
   * cannot be asked is pulled. `0` turns the sweep off; updates are then only discovered
   * when the operator checks by hand. Discovery pulls, but never installs: a found version becomes
   * a pending update the operator still reviews. The core's own update discovery shares this knob.
   */
    updateCheckIntervalMs?: number;
    /**
   * Whether boot converges managed apps to what their deployed records prescribe (default
   * true). The application-builder flow: consent in a test environment, deploy only the
   * configuration tree, restart — the core installs or updates whatever the records claim, gated
   * by the recorded consent checksum. `false` turns it off; the records then only describe.
   */
    reconcileOnBoot?: boolean;
    /**
   * The core's own container, for self-update. Normally left unset: the core inspects its own
   * hostname — inside a container that is the short container id — and follows the image
   * reference that container was created from, so the operator's compose file stays the single
   * place the channel is chosen.
   */
    core?: {
    /** Container name/id of the core itself. Set only when autodetection cannot work, e.g. a
     *  compose file that assigns a custom `hostname` differing from the container name. */
        containerName?: string;
        /** Image reference the core follows for updates, overriding the one its container was
     *  created from. */
        image?: string;
        /**
     * How long the core update waits for its candidate to boot, apply its migrations and report
     * itself (milliseconds, default 300000). Larger than the apps' knob on purpose: the
     * candidate runs the whole system boot plus every shipped migration of the jump.
     */
        updateConfirmTimeoutMs?: number;
        /**
     * How long the core update watches its updater container after starting it (milliseconds,
     * default 60000). The swap normally stops this process well inside that window; the watch
     * exists for the updater that exits without swapping, which would otherwise leave the run
     * hanging forever. Reaching the deadline is not a failure — the watch simply ends.
     */
        swapWatchMs?: number;
    };
}

/**
 * Cloud Connect: the link of this installation to herp Cloud. Every key is optional, because an
 * operator's config file replaces default.json as a whole. `getCloudConfig` fills in what is
 * missing.
 */
export interface ICloudConfiguration {
    /**
   * Whether Cloud Connect exists at all (default on; it stays dormant until a pairing code is
   * claimed). Off removes its routes and its service: the switch for an air-gapped installation.
   * Environment values arrive as strings, so `true`, `1`, `on` and `yes` mean on and `false`, `0`,
   * `off` and `no` mean off, in any case and with blanks around them. Anything else means off as
   * well, and says so in the system log: a switch that keeps the core off the internet must not be
   * turned on by a typo.
   */
    enabled?: boolean | number | string;
    /**
   * The instance's private key, a PKCS#8 PEM with mode 0600 (default `keys/cloud/instance.pem`,
   * relative to the working directory). Deliberately outside `data/` and out of every backup: a
   * restored or copied installation must not be able to speak for this one. A random host marker
   * lies beside it for the fingerprint. A lost key costs a new pairing, never data: the operator
   * disconnects the instance in herp Cloud and pairs it again with a new code.
   */
    keyPath?: string;
    /**
   * Cloud Connect's files that may travel with the backups (default `data/cloud`), such as the
   * development anchor a core running from its TypeScript sources reads. Nothing secret lies here.
   */
    dataPath?: string;
    /** Days a daily audit file of tunnelled requests is kept (default 90). */
    auditRetentionDays?: number | string;
}

/** The Cloud Connect settings with defaults filled in and paths resolved against the working directory. */
export interface ICloudSettings {
    enabled: boolean;
    keyPath: string;
    dataPath: string;
    auditRetentionDays: number;
    /**
   * The values that were not understood or are risky, as readable sentences. Reading the settings
   * never logs, because every caller reads them anew; the boot reports these once
   * (`reportCloudConfigWarnings`).
   */
    warnings: Array<string>;
}

/**
 * The secret store (notes/SECRETS_PLAN.md). Every key is optional for the same reason as `cloud`.
 */
export interface ISecretsConfiguration {
    /**
   * The keyring file, a JSON file with mode 0600 (relative to the working directory). There is no
   * default on purpose: without it no secret can be written, because a keyring that lands in the
   * container layer is lost with the next update. Back it up apart from the database: a database
   * dump together with the keyring opens every secret. Not in `data/`, which travels with the
   * database backup, and not in `keys/`, which is never backed up.
   */
    keyPath?: string;
    /**
   * Whether an app the core does not run (an external app) may have secret settings (default off).
   * Off, only a managed app can have them, because anyone with the right to register an app can
   * register one the core does not run and point it to another host. Turn it on only on purpose,
   * when you build your own app that cannot be managed. The app then reads its secret settings in
   * plain text from herp, so the connection from the app to herp (the herp URL the app calls) must
   * use https or stay inside a trusted network. Turned off again later, the stored secrets of
   * external apps stay, but the apps no longer get them. Read like `cloud.enabled`: `true`, `1`, `on` and `yes` mean on, anything else off.
   * Env: `secrets__externalApps=true`.
   */
    externalApps?: boolean | number | string;
}

/** The secret store settings with the path resolved against the working directory. */
export interface ISecretsSettings {
    /** Undefined when not configured: then no secret can be written. */
    keyPath: string | undefined;
    /** Whether external apps may have secret settings, see `ISecretsConfiguration.externalApps`. */
    externalApps: boolean;
    /** As `ICloudSettings.warnings`; the boot reports them once (`SecretService.reportAtBoot`). */
    warnings: Array<string>;
}

export interface IBlobConfiguration {
    /** Root directory of the content-addressed blob store. */
    path: string;
    /** Directory for asset preview thumbnails (per-asset, replaceable —
   *  deliberately OUTSIDE the immutable blob store). */
    thumbnailsPath?: string;
}

export function getDatabaseConfig(): IDataConfiguration {
    return nconf.get("database");
}

export function getServerConfigs(): IServerConfigurations {
    return nconf.get("server");
}

export function getSearchConfig(): ISearchConfiguration {
    return nconf.get("search") ?? {};
}

export function getConfigurationManagement(): IConfigurationManagement {
    return nconf.get("configurationManagement");
}

/** See `IConfigurationManagement.writeEnsureMigrations`; read anew on every call. */
export function getWriteEnsureMigrations(): boolean {
    const value = (nconf.get("configurationManagement") as IConfigurationManagement | undefined)?.writeEnsureMigrations;
    return value !== undefined && SWITCH_ON.includes(String(value).trim().toLowerCase());
}

export function getContainerRuntimeConfig(): IContainerRuntimeConfiguration {
    const config = nconf.get("containerRuntime") ?? {};
    const namespace = readContainerNamespace(config.namespace);
    return { provider: "none", socketPath: "/var/run/docker.sock", appDataPath: "data/apps", ...config, namespace: namespace || undefined };
}

/** What a container namespace may look like: safe as the start of a docker name and of a folder name. */
const CONTAINER_NAMESPACE_PATTERN = /^[a-z0-9]([a-z0-9-]{0,22}[a-z0-9])?$/;

/**
 * The namespace of this instance on the docker host, or an empty string when none is set (see
 * `IContainerRuntimeConfiguration.namespace`). Read anew on every call. A value that is not valid
 * throws: ignoring it would let this instance work on containers without its prefix.
 */
export function getContainerNamespace(): string {
    const config: { namespace?: unknown } = nconf.get("containerRuntime") ?? {};
    return readContainerNamespace(config.namespace);
}

/** Checks a configured namespace. Nothing, null and an empty string mean no namespace. */
function readContainerNamespace(configured: unknown): string {
    if (configured === undefined || configured === null || configured === "") {
        return "";
    }
    const value = typeof configured === "number" ? String(configured) : configured;
    if (typeof value !== "string" || !CONTAINER_NAMESPACE_PATTERN.test(value)) {
        throw new Error(
            `containerRuntime.namespace is ${JSON.stringify(configured)}, which is no valid namespace. `
      + `Use lowercase letters, digits and "-", at most 24 characters, starting and ending with a letter or digit. `
      + `Leave it empty for no namespace.`,
        );
    }
    return value;
}

export function getBlobConfig(): IBlobConfiguration {
    const config = nconf.get("blobs") ?? { path: "data/blobs" };
    return { thumbnailsPath: "data/thumbnails", ...config };
}

/** Whether `target` is `folder` or lies somewhere below it; both absolute. */
function isPathWithin(folder: string, target: string): boolean {
    const relative = path.relative(folder, target);
    return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

const SWITCH_ON = ["true", "1", "on", "yes"];
const SWITCH_OFF = ["false", "0", "off", "no"];

/**
 * The Cloud Connect settings, read anew on every call, so a spec can switch them with `nconf.set`
 * and nothing depends on when a module was loaded. See `ICloudConfiguration` for the meaning and the
 * strict reading of `enabled`.
 */
export function getCloudConfig(): ICloudSettings {
    const raw: unknown = nconf.get("cloud");
    // A bare value (`"cloud": false`) is read as the switch, so it cannot leave Cloud Connect on.
    const configured: ICloudConfiguration = raw === undefined
        ? {}
        : typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : { enabled: String(raw) };
    const warnings: Array<string> = [];

    let enabled = true;
    if (configured.enabled !== undefined) {
        const value = String(configured.enabled).trim().toLowerCase();
        enabled = SWITCH_ON.includes(value);
        if (!enabled && !SWITCH_OFF.includes(value)) {
            warnings.push(`cloud.enabled is ${JSON.stringify(configured.enabled)}, which is neither on (true, 1, on, yes) nor off (false, 0, off, no); Cloud Connect stays off.`);
        }
    }

    const readPath = (key: "keyPath" | "dataPath", fallback: string): string => {
        const value = configured[key];
        if (value === undefined) {
            return path.resolve(fallback);
        }
        if (typeof value !== "string" || !value.trim()) {
            warnings.push(`cloud.${key} is ${JSON.stringify(value)}, which is no path; Cloud Connect uses ${fallback}.`);
            return path.resolve(fallback);
        }
        return path.resolve(value.trim());
    };
    const keyPath = readPath("keyPath", "keys/cloud/instance.pem");
    const dataPath = readPath("dataPath", "data/cloud");

    // The key must stay out of the backups (see `keyPath`): `data/` is the folder the deployment
    // backs up, and `dataPath` travels with it by definition.
    if (isPathWithin(path.resolve("data"), keyPath) || isPathWithin(dataPath, keyPath)) {
        warnings.push(`cloud.keyPath ${keyPath} lies in the backed-up data folder; a restored backup could then speak for this instance. Move the key outside data/.`);
    }

    let auditRetentionDays = 90;
    if (configured.auditRetentionDays !== undefined) {
        const value: unknown = configured.auditRetentionDays;
        const days = typeof value === "number" || typeof value === "string" ? Number(value) : Number.NaN;
        if (Number.isInteger(days) && days >= 1) {
            auditRetentionDays = days;
        } else {
            warnings.push(`cloud.auditRetentionDays is ${JSON.stringify(configured.auditRetentionDays)}, which is no whole number of days from 1; the audit is kept 90 days.`);
        }
    }

    return { enabled, keyPath, dataPath, auditRetentionDays, warnings };
}

/**
 * The secret store settings, read anew on every call like `getCloudConfig`. A missing or blank
 * `keyPath` means not configured; a path in a folder with the wrong backup rule is used, but warned.
 * `externalApps` is on only when set on purpose, and warned while it is on.
 */
export function getSecretsConfig(): ISecretsSettings {
    const raw: unknown = nconf.get("secrets");
    const configured: ISecretsConfiguration = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {};
    const warnings: Array<string> = [];
    const externalApps = readExternalApps(configured.externalApps, warnings);

    const value: unknown = configured.keyPath;
    if (value === undefined || value === null || value === "") {
        return { keyPath: undefined, externalApps, warnings };
    }
    if (typeof value !== "string" || !value.trim()) {
        warnings.push(`secrets.keyPath is ${JSON.stringify(value)}, which is no path; no secret can be written.`);
        return { keyPath: undefined, externalApps, warnings };
    }
    const keyPath = path.resolve(value.trim());

    const cloudKeys = path.dirname(path.dirname(getCloudConfig().keyPath));
    if (isPathWithin(path.resolve("data"), keyPath)) {
        warnings.push(`secrets.keyPath ${keyPath} lies in the data folder, which is backed up with the database; a backup would then open every secret. Move the keyring to its own volume.`);
    } else if (isPathWithin(path.resolve("keys"), keyPath) || isPathWithin(cloudKeys, keyPath)) {
        warnings.push(`secrets.keyPath ${keyPath} lies in the keys folder, which is never backed up; a lost keyring makes every secret unreadable. Move it to its own volume.`);
    }
    return { keyPath, externalApps, warnings };
}

/** The `secrets.externalApps` switch, read strictly: a typo must not turn it on. Adds its warnings. */
function readExternalApps(configured: unknown, warnings: Array<string>): boolean {
    if (configured === undefined || configured === null) {
        return false;
    }
    const value = String(configured).trim().toLowerCase();
    if (SWITCH_ON.includes(value)) {
        warnings.push("secrets.externalApps is on, so apps the core does not run can have secret settings. These apps read the values in plain text from herp. Make sure the connection from each of these apps to herp (the herp URL the app calls) uses https or stays inside a trusted network.");
        return true;
    }
    if (!SWITCH_OFF.includes(value)) {
        warnings.push(`secrets.externalApps is ${JSON.stringify(configured)}, which is neither on (true, 1, on, yes) nor off (false, 0, off, no); external apps cannot have secret settings.`);
    }
    return false;
}

export function getAppConfigs(): IAppConfigurations {
    return nconf.get("app");
}

/**
 * The Versions module's system-wide settings with defaults resolved — the
 * `app.versions` key is optional in every config file.
 */
export function getVersionsConfig(): Required<NonNullable<IAppConfigurations["versions"]>> {
    const configured = (nconf.get("app") as IAppConfigurations | undefined)?.versions ?? {};
    return { squashWindowMinutes: configured.squashWindowMinutes ?? 10 };
}

/** The `app.mobile` section as configured, or an empty one. */
function getMobileSection(): NonNullable<IAppConfigurations["mobile"]> {
    return (nconf.get("app") as IAppConfigurations | undefined)?.mobile ?? {};
}

/**
 * The phone connection settings the browser renders into the pairing QR code. Only the public
 * keys are passed on — `sessionDays` and anything else under `app.mobile` stay on the server.
 */
export function getMobileConfig(): IMobileConnectionSettings {
    const configured = getMobileSection();
    const settings: IMobileConnectionSettings = {};
    for (const key of ["name", "ssid", "localUrl"] as const) {
        const value = configured[key];
        if (typeof value === "string" && value.trim() !== "") {
            settings[key] = value.trim();
        }
    }
    return settings;
}

/**
 * How long a paired phone's session lasts, in days (`app.mobile.sessionDays`, default 90). An
 * env variable arrives as a string, and anything that is not a positive number falls back to the
 * default rather than minting sessions that end immediately.
 */
export function getMobileSessionDays(): number {
    const days = Number(getMobileSection().sessionDays);
    return Number.isFinite(days) && days > 0 ? days : 90;
}

/**
 * The operator's free-form configuration values, published into every root
 * context. Optional in the server config — a missing key is an empty set, not
 * a crash on the first websocket connect.
 */
export function getConfigurationValues(): {[key: string]: unknown} {
    return nconf.get("configurationValues") ?? {};
}

