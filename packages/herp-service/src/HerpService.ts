import type { IMicroservice, IServiceInstallationData, IServiceManifest, IServiceMigration, IServiceNodeConfiguration, IServiceRelease, IServiceTask } from "herp-types";
import type { ConnectionDetails } from "herp-connect";
import type { FastifyBaseLogger, FastifyInstance, FastifyTypeProvider, RawServerDefault } from "fastify";
import HerpConnect from "herp-connect";
import HerpServiceConfiguration from "./HerpServiceConfiguration.js";
import HerpServiceInstance from "./HerpServiceInstance.js";
import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import { IncomingMessage, ServerResponse } from "http";
import HerpServiceTask from "./HerpServiceTask.js";
import HerpServiceNode from "./HerpServiceNode.js";
import HerpServiceAddon from "./HerpServiceAddon.js";
import HerpServiceUiAddon from "./HerpServiceUiAddon.js";

export { HerpServiceConfiguration, HerpServiceInstance, HerpServiceUiAddon, HerpServiceAddon, HerpServiceNode };

export interface IServiceConfiguration<C = {}> {
    connection: ConnectionDetails;
    server: {
      port: number;
      host: string;
      routePrefix?: string;
      ui_base_path?: string;
    }
    service: {
        id: string;
    } & C
}

export interface IHerpServiceOptions {
    configurationPath?: string;
    /**
     * Directory holding the bundle configuration this service ships, read once at startup.
     *
     * Contains plain config ymls — the same files the configurations tree holds — and the folder
     * layout is free: a file may carry several documents, and subfolders are only there for the
     * developer's benefit. The core derives the ensure operations from them at install, so nothing
     * here is sequenced or generated; it is the current state of the bundle, readable and diffable
     * per object in the service's own git history.
     */
    configPath?: string;
    /**
     * Directory holding the migration yml files this service ships, read once at startup.
     *
     * Each file is one migration in the shape `capture-bundle` emits (`bundle`, `label`,
     * `operations`) — so a captured export can be dropped in, copied or moved as a plain file.
     * Files are applied in filename order, which makes a numeric prefix (0001__…) the way to
     * pin sequence. Everything found here is appended to the manifest's own `migrations`.
     */
    migrationsPath?: string;
    /**
     * Directory holding the release notes this service ships, read once at startup.
     *
     * One markdown file per version, named after the version it describes (`1.4.0.md`) — the file
     * name *is* the version, so nothing has to be kept in sync. The core returns the notes between
     * the installed and the new version when an operator reviews an update, which is the one moment
     * a service gets to explain in prose what a diff of config objects cannot: what the change
     * means, and what the operator has to do about it.
     *
     * The content is shipped untouched, frontmatter and all. The core parses it, so what the
     * frontmatter may say can grow without every service having to be rebuilt.
     */
    releasesPath?: string;
    cache?: {
        /** Enable or disable the GET request cache. Default: true */
        enabled?: boolean;
        /** Time-to-live in seconds. Default: 1 */
        ttl?: number;
    };
}

export default class HerpService<ServiceConfiguration = {}> {

    private _configuration: HerpServiceConfiguration<IServiceConfiguration<ServiceConfiguration>>;
    get configuration() {
        return this._configuration;
    }

    private _connector: HerpConnect;
    get connector() {
        return this._connector;
    }

    private _service: HerpServiceInstance;
    get service() {
        return this._service;
    }

    private _options?: IHerpServiceOptions;
    get options() {
        return this._options;
    }

    private _addons: Map<string, HerpServiceAddon> = new Map();
    get addons() {
        return this._addons;
    }

    constructor(serviceInformation: Omit<IMicroservice, "host" | "port">, installationData: IServiceInstallationData, options?: IHerpServiceOptions) {
        this._options = options;

        // Create a configuration manager to store connection details, microservice settings and so on.
        this._configuration = new HerpServiceConfiguration<IServiceConfiguration<ServiceConfiguration>>(options?.configurationPath ?? Path.join(import.meta.dirname, `config${process.env.NODE_ENV ? "." + process.env.NODE_ENV : ""}.json`,), {
            connection: {
                apiKey: "",
                apiSecret: "",
                host: "http://localhost",
                port: 5050,
                routePrefix: "/api",
            },
            server: {
                port: 6100,
                host: "localhost",
            }
        });

        // A core-managed container reaches the herp api at a different address than a locally-run
        // service does: the core injects HERP_API_HOST/HERP_API_PORT (e.g. host.docker.internal for
        // an api running on the host) so the connector points back at the api from inside the
        // container. Without an env, the configured connection is used unchanged (local dev).
        const connection = {
            ...this._configuration.get().connection,
            ...(process.env.HERP_API_HOST ? { host: process.env.HERP_API_HOST } : {}),
            ...(process.env.HERP_API_PORT ? { port: Number(process.env.HERP_API_PORT) } : {}),
        };
        this._connector = new HerpConnect(connection, {
            cache: options?.cache,
        });

        this._service = new HerpServiceInstance(this._connector,
            //@ts-ignore
            {
                // A core-managed container gets its docker-reachable host injected as
                // HERP_SERVICE_HOST, so it self-registers a reachable address automatically (no
                // manual host entry). A dev service started via `pnpm` has no such env and falls
                // back to its configured host (localhost) — working exactly as before this feature.
                host: process.env.HERP_SERVICE_HOST ?? this._configuration.get().server.host,
                port: this._configuration.get().server.port,
                ...serviceInformation,
            },
        installationData);

        // Handle after installation logic like saving api key and secret to config
        this._service.on("installed", (data) => {
            this._configuration.set("connection", {
                apiKey: data.apiKey,
                apiSecret: data.apiSecret,
            });
            this._configuration.save();
        });

        // Restart task
        const restartTask = this.task({
            name: "restart",
            title: "Restart",
            path: "/restart",
            confirmDialogText: "Do you really want to restart the service?",
            confirmDialogButtonText: "Restart",
        });

        restartTask.onStart(async () => {
            process.exit(0);
        });

        // Clear Cache task (only when cache is enabled)
        const cacheEnabled = options?.cache?.enabled ?? true;
        if (cacheEnabled) {
            const clearCacheTask = this.task({
                name: "clear-cache",
                title: "Clear Cache",
                path: "/clear-cache",
            });

            clearCacheTask.onStart(async () => {
                this._connector.clearCache();
                return { data: null, done: true };
            });
        }
    }

    /**
     * Run work that needs an authenticated connector.
     *
     * A service only receives its apiKey/apiSecret with the install callback, so anything
     * calling the api before that is answered with 401. Left unhandled inside a floating
     * promise that ends the process — which means a freshly added managed container dies
     * before it can ever be installed.
     *
     * The callback therefore fires immediately when credentials are already known (restart
     * of an installed service, read from the persisted configuration) and otherwise once
     * the install callback has delivered them. Rejections are logged, never fatal.
     */
    public onReady(callback: () => void | Promise<void>): void {
        const run = () => {
            try {
                const result = callback();
                if (result instanceof Promise) {
                    result.catch((error) => console.error("onReady callback failed:", error));
                }
            } catch (error) {
                console.error("onReady callback failed:", error);
            }
        };

        if (this._connector.config.apiKey) {
            run();
            return;
        }

        this._service.on("installed", () => run());
    }

    public routes(register: (instance: FastifyInstance<RawServerDefault, IncomingMessage, ServerResponse<IncomingMessage>, FastifyBaseLogger, FastifyTypeProvider>) => void) {
        this._service.fastify.register(function (instance, opts, done) {

            register(instance);

            done();
        }, { prefix: this._configuration.get().server.routePrefix ?? "" });
    }

    public task<Start, Status = Start, Done = Start, Abort = Start> (taskConfiguration: IServiceTask): HerpServiceTask<Start, Status, Done, Abort> {
        return this._service.task<Start, Status, Done, Abort>(taskConfiguration);
    }

    /** Declare a workflow node this service provides (see HerpServiceNode). */
    public node<
        TInputs = Record<string, unknown>,
        TOutputs extends Record<string, unknown> = Record<string, unknown>,
        TConfig = Record<string, unknown>,
    >(nodeConfiguration: IServiceNodeConfiguration): HerpServiceNode<TInputs, TOutputs, TConfig> {
        return this._service.node<TInputs, TOutputs, TConfig>(nodeConfiguration);
    }

    public async addon(addon: HerpServiceAddon, options?: any) {
        this._addons.set(addon.constructor.name, addon);
        await addon.register(this, options);
    }

}

/** Files that live in a configuration tree without being a configuration themselves. */
const NON_CONFIG_PATTERNS: Array<RegExp> = [
    /\.migration\.ya?ml$/,
    /(^|\/)indexes\.ya?ml$/,
];


/**
 * Read the bundle configuration a service ships, walking the directory recursively.
 *
 * Every yml is parsed with `loadAll`, so one file may hold several documents — the layout is the
 * developer's to choose, and the core only ever sees a flat list of config objects. Files the
 * configuration tree also treats as non-configuration (migrations, index definitions) are skipped
 * silently; anything else without a `type` is a mistake and says so.
 */
function loadConfigurations(directory: string): NonNullable<IServiceInstallationData["configurations"]> {
    if (!Fs.existsSync(directory)) {
        throw new Error(`Configuration directory "${directory}" does not exist`);
    }

    const configurations: NonNullable<IServiceInstallationData["configurations"]> = [];

    const walk = (current: string): void => {
        for (const entry of Fs.readdirSync(current, { withFileTypes: true })) {
            const fullPath = Path.join(current, entry.name);

            if (entry.isDirectory()) {
                walk(fullPath);
                continue;
            }
            if (!entry.name.endsWith('.yml') && !entry.name.endsWith('.yaml')) {
                continue;
            }
            if (NON_CONFIG_PATTERNS.some((pattern) => pattern.test(fullPath))) {
                continue;
            }

            const documents = yaml.loadAll(Fs.readFileSync(fullPath, 'utf8')) as Array<Record<string, unknown>>;
            for (const document of documents) {
                if (!document || typeof document !== 'object') {
                    continue; // empty document, e.g. a trailing --- separator
                }
                if (typeof document.type !== 'string' || typeof document._hid !== 'string') {
                    throw new Error(`"${Path.relative(directory, fullPath)}" holds a document without type or _hid`);
                }
                configurations.push(document as NonNullable<IServiceInstallationData["configurations"]>[number]);
            }
        }
    };

    walk(directory);
    return configurations;
}


/**
 * Read every migration yml in a directory, in filename order.
 *
 * Keeping these as plain yml files — the exact output of `capture-bundle` — means a service author
 * can copy, move and diff them like any other configuration file instead of maintaining a generated
 * blob inside the source. Filename order is preserved so several migrations of one version keep
 * their sequence; ordering *between* versions is the core's job, which compares them as semver.
 */
function loadMigrations(directory: string): Array<IServiceMigration> {
    if (!Fs.existsSync(directory)) {
        throw new Error(`Migration directory "${directory}" does not exist`);
    }

    return Fs.readdirSync(directory)
        .filter((file) => file.endsWith('.yml') || file.endsWith('.yaml'))
        .sort()
        .map((file) => {
            const parsed = yaml.load(Fs.readFileSync(Path.join(directory, file), 'utf8')) as IServiceMigration;

            // A malformed migration must fail loudly here: silently shipping nothing would look
            // like a successful install that configured half a bundle.
            if (!parsed || typeof parsed !== 'object' || !parsed.bundle || !Array.isArray(parsed.operations)) {
                throw new Error(`"${file}" is not a service migration (expected bundle, version, label, operations)`);
            }

            // Without a version the core cannot tell whether this migration is already applied, and
            // a mutative operation that runs a second time does not fail silently — it corrupts.
            if (typeof parsed.version !== 'string' || !parsed.version.trim()) {
                throw new Error(`"${file}" has no version — a migration must state which service version it belongs to`);
            }

            return { ...parsed, label: parsed.label ?? file.replace(/\.ya?ml$/, '') };
        });
}


/**
 * Read the release notes a directory holds, one per version.
 *
 * Deliberately the least strict of the three loaders: the file name becomes the version and the
 * content is passed on byte for byte, unread. The neighbouring loaders throw on malformed content
 * because a half-applied bundle is worse than no install — prose has no such failure mode, so
 * nothing here can make a service refuse to start over a typo in its own changelog.
 *
 * A missing directory *is* still an error, exactly as it is for the other two: the option was passed
 * on purpose, and a folder that did not make it into the image is a packaging mistake worth finding
 * at startup rather than in front of an operator reviewing an update.
 */
function loadReleases(directory: string): Array<IServiceRelease> {
    if (!Fs.existsSync(directory)) {
        throw new Error(`Release notes directory "${directory}" does not exist`);
    }

    return Fs.readdirSync(directory)
        .filter((file) => file.endsWith('.md'))
        .sort()
        .map((file) => ({
            version: file.replace(/\.md$/, ''),
            notes: Fs.readFileSync(Path.join(directory, file), 'utf8'),
        }));
}


/**
 * Build a service from a single declarative manifest.
 *
 * This is the thin-SDK authoring entry: instead of hand-writing the `serviceInformation` +
 * `installData` split in every `index.ts`, a service declares one {@link IServiceManifest} and
 * gets back a fully configured {@link HerpService}. The core is unchanged — `defineService`
 * produces exactly the two positional arguments the constructor already accepts.
 */
export function defineService<ServiceConfiguration = {}>(
    manifest: IServiceManifest,
    options?: IHerpServiceOptions,
): HerpService<ServiceConfiguration> {
    const serviceInformation: Omit<IMicroservice, "host" | "port"> = {
        _hid: manifest.hid,
        type: "microservice",
        name: manifest.name,
        label: manifest.label,
        description: manifest.description,
        bundle: manifest.bundle,
        version: manifest.version,
        endpoints: [],
    };

    const installationData: IServiceInstallationData = {
        // Strip the manifest-only `required` flag before it reaches the core install endpoint,
        // which rejects unknown keys on a permission entry.
        permissions: manifest.permissions?.map((permission) => ({
            label: permission.label,
            type: permission.type,
            schema: permission.schema,
            actions: permission.actions,
            ...(permission.fields ? { fields: permission.fields } : {}),
            ...(permission.filter !== undefined ? { filter: permission.filter } : {}),
        })),
        configurations: [
            ...(manifest.configurations ?? []),
            ...(options?.configPath ? loadConfigurations(options.configPath) : []),
        ],
        migrations: [
            ...(manifest.migrations ?? []),
            ...(options?.migrationsPath ? loadMigrations(options.migrationsPath) : []),
        ],
        releases: [
            ...(manifest.releases ?? []),
            ...(options?.releasesPath ? loadReleases(options.releasesPath) : []),
        ],
    };

    return new HerpService<ServiceConfiguration>(serviceInformation, installationData, options);
}