import type { IMicroservice, IServiceInstallationData, IServiceManifest, IServiceMigration, IServiceNodeConfiguration, IServiceTask } from "herp-types";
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
     * Directory holding the migration yml files this service ships, read once at startup.
     *
     * Each file is one migration in the shape `capture-bundle` emits (`bundle`, `label`,
     * `operations`) — so a captured export can be dropped in, copied or moved as a plain file.
     * Files are applied in filename order, which makes a numeric prefix (0001__…) the way to
     * pin sequence. Everything found here is appended to the manifest's own `migrations`.
     */
    migrationsPath?: string;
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

/**
 * Read every migration yml in a directory, in filename order.
 *
 * Keeping these as plain yml files — the exact output of `capture-bundle` — means a service author
 * can copy, move and diff them like any other configuration file instead of maintaining a generated
 * blob inside the source. Order is the sorted filename, so a numeric prefix pins the sequence.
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
                throw new Error(`"${file}" is not a service migration (expected bundle, label, operations)`);
            }

            return { ...parsed, label: parsed.label ?? file.replace(/\.ya?ml$/, '') };
        });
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
        configurations: manifest.configurations ?? [],
        migrations: [
            ...(manifest.migrations ?? []),
            ...(options?.migrationsPath ? loadMigrations(options.migrationsPath) : []),
        ],
    };

    return new HerpService<ServiceConfiguration>(serviceInformation, installationData, options);
}