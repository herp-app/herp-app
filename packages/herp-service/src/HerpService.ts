import type { IMicroservice, IServiceManifest, IServiceNodeConfiguration, IServiceTask } from "herp-types";
import type { ConnectionDetails } from "herp-connect";
import type { FastifyBaseLogger, FastifyInstance, FastifyTypeProvider, RawServerDefault } from "fastify";
import HerpConnect from "herp-connect";
import HerpServiceConfiguration from "./HerpServiceConfiguration.js";
import HerpServiceInstance from "./HerpServiceInstance.js";
import * as Path from 'path';
import * as Fs from 'fs';
import { IncomingMessage, ServerResponse } from "http";
import HerpServiceTask from "./HerpServiceTask.js";
import HerpServiceNode from "./HerpServiceNode.js";
import HerpServiceAddon from "./HerpServiceAddon.js";
import HerpServiceUiAddon from "./HerpServiceUiAddon.js";
import { loadInstallationData, loadReleaseImages, loadServiceIcon, readManifest } from "./serviceManifest.js";
import { configurationPathOf } from "herp-types/service";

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

/**
 * Runtime behaviour only — everything a service *ships* is declared in its manifest.
 *
 * There is no path here on purpose. A path in code is invisible to anyone who did not build the
 * image, and the same folders have to be found by the core, which never sees this file.
 */
export interface IHerpServiceOptions {
    /**
     * The directory the manifest and the shipped folders are read from. Defaults to the process's
     * working directory — which in a container is the image's `WORKDIR`, the one place the core can
     * see as well, so both sides agree on where a service keeps its things without being told.
     *
     * Set it when the process is started from somewhere else than the service folder.
     */
    workdir?: string;
    cache?: {
        /** Enable or disable the GET request cache. Default: true */
        enabled?: boolean;
        /** Time-to-live in seconds. Default: 1 */
        ttl?: number;
    };
}

/** The file inside the configuration folder that holds what a service was given at install. */
export const CONFIGURATION_FILE = 'config.json';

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

    private _manifest: IServiceManifest;
    /** What this service says it is, as read from its manifest.yml. */
    get manifest() {
        return this._manifest;
    }

    private _workdir: string;
    /** The directory the manifest was read from — the service's root, for anything resolving files. */
    get workdir() {
        return this._workdir;
    }

    private _addons: Map<string, HerpServiceAddon> = new Map();
    get addons() {
        return this._addons;
    }

    /**
     * Start a service from the manifest in its working directory.
     *
     * `new HerpService()` is the whole of it: what the service is called, which bundle it owns, what
     * version it is at and what it delivers are all read from `manifest.yml`, so the same facts the
     * core needs are in a file the operator can read instead of compiled into a bundle.
     */
    constructor(options?: IHerpServiceOptions) {
        this._options = options;

        const workdir = options?.workdir ?? process.cwd();
        this._workdir = workdir;
        this._manifest = readManifest(workdir);

        // The manifest travels with the installation data, so the core is told what this service is
        // by the same file whichever way it asked — over the endpoint here, or read out of the image
        // before this process ever ran. Nothing downstream has to know which of the two happened.
        // The icon rides along the same way: identity, outside the consented payload — and so do
        // the images the release notes reference, which a review renders instead of ever fetching
        // anything external.
        const delivered = loadInstallationData(this._manifest, workdir);
        const installationData = {
            ...delivered,
            manifest: this._manifest,
            icon: loadServiceIcon(this._manifest, workdir),
            releaseImages: loadReleaseImages(this._manifest, workdir, delivered.releases ?? []),
        };

        const serviceInformation: Omit<IMicroservice, "host" | "port"> = {
            _hid: this._manifest.hid,
            type: "microservice",
            name: this._manifest.name,
            label: this._manifest.label,
            description: this._manifest.description,
            bundle: this._manifest.bundle,
            version: this._manifest.version,
            endpoints: [],
        };

        // Where this service's own configuration lives — the manifest's word, so the core mounts to
        // the same place. The folder has to exist before the first save: in a container it is the
        // core's bind-mount and is there already, run from a checkout it usually is not.
        const configurationDirectory = Path.resolve(workdir, configurationPathOf(this._manifest));
        Fs.mkdirSync(configurationDirectory, { recursive: true });

        // Create a configuration manager to store connection details, microservice settings and so on.
        this._configuration = new HerpServiceConfiguration<IServiceConfiguration<ServiceConfiguration>>(Path.join(configurationDirectory, CONFIGURATION_FILE), {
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
