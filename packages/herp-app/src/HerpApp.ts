import type { IApp, IAppManifest, IAppNodeConfiguration, IAppTask } from "herp-types";
import type { ConnectionDetails } from "herp-connect";
import type { FastifyBaseLogger, FastifyInstance, FastifyTypeProvider, RawServerDefault } from "fastify";
import HerpConnect from "herp-connect";
import HerpAppConfiguration from "./HerpAppConfiguration.js";
import HerpAppInstance, { DEFAULT_PUBLIC_PORT, type SettingsChangedHandler } from "./HerpAppInstance.js";
import * as Path from 'path';
import * as Fs from 'fs';
import { IncomingMessage, ServerResponse } from "http";
import HerpAppTask from "./HerpAppTask.js";
import HerpAppNode from "./HerpAppNode.js";
import HerpAppAddon from "./HerpAppAddon.js";
import HerpAppUiAddon from "./HerpAppUiAddon.js";
import { loadAppDocs, loadInstallationData, loadReleaseImages, loadAppIcon, readManifest } from "./appManifest.js";
import { configurationPathOf } from "herp-types/app";
import { userConnectorOf, type UserTokenSource } from "./userConnector.js";
import { AppSettingsError, type AppSettingsErrorReason } from "./appSettings.js";
import { sidecarAddress, type ISidecarAddress } from "./sidecars.js";

/**
 * @file The app SDK's entry: HerpApp starts an app from its manifest, with its configuration, the
 * connector to the core with the credentials handed over at install, the listeners for the core
 * (routes, tasks, workflow nodes, widget bundles, the readme and docs on `/install/docs`) and for
 * the outside (publicRoutes), parked files and addons. It gives a route or a node a connector
 * acting as the user the core forwarded a token for (`userConnector`, for an app granted
 * actAsUser), reads the app's own settings with their secrets (`settings`) and runs a handler when
 * an admin saved them (`onSettingsChanged`). It also says where a sidecar the core started for the
 * app is reached (`sidecar`).
 */

export { HerpAppConfiguration, HerpAppInstance, HerpAppUiAddon, HerpAppAddon, HerpAppNode };
export { AppSettingsError, sidecarAddress };
export type { UserTokenSource, AppSettingsErrorReason, SettingsChangedHandler, ISidecarAddress };

export interface IAppConfiguration<C = {}> {
    connection: ConnectionDetails;
    server: {
      port: number;
      host: string;
      routePrefix?: string;
      ui_base_path?: string;
      /**
       * The port public routes are served on — the one an app's manifest declares as ingress.
       *
       * Only listened on when the app registers public routes; see {@link HerpApp.publicRoutes}.
       * Defaults to {@link DEFAULT_PUBLIC_PORT}.
       */
      publicPort?: number;
    }
    /**
     * The app's own settings (`app.app` in its config.json). Always an object: the SDK defaults
     * it to `{}`, so an app can read its keys on a fresh installation whose file carries only
     * the connection the core wrote.
     */
    app: C
}

/**
 * Runtime behaviour only — everything an app *ships* is declared in its manifest.
 *
 * There is no path here on purpose. A path in code is invisible to anyone who did not build the
 * image, and the same folders have to be found by the core, which never sees this file.
 */
export interface IHerpAppOptions {
    /**
     * The directory the manifest and the shipped folders are read from. Defaults to the process's
     * working directory — which in a container is the image's `WORKDIR`, the one place the core can
     * see as well, so both sides agree on where an app keeps its things without being told.
     *
     * Set it when the process is started from somewhere else than the app folder.
     */
    workdir?: string;
    cache?: {
        /** Enable or disable the GET request cache. Default: true */
        enabled?: boolean;
        /** Time-to-live in seconds. Default: 1 */
        ttl?: number;
    };
}

/** The file inside the configuration folder that holds what an app was given at install. */
export const CONFIGURATION_FILE = 'config.json';

export default class HerpApp<AppConfiguration = {}> {

    private _configuration: HerpAppConfiguration<IAppConfiguration<AppConfiguration>>;
    get configuration() {
        return this._configuration;
    }

    private _connector: HerpConnect;
    get connector() {
        return this._connector;
    }

    /**
     * A connector acting as the user a request comes from — the route's request as the core's proxy
     * forwarded it, or a node's execute request (`request.userToken`) — with that user's data rights,
     * no administration (workflows it starts aside: they run as the user). Nothing when the request
     * carries no user token: the app's manifest does
     * not ask for `actAsUser`, the operator did not grant it, or no user was authenticated.
     */
    public userConnector(source: UserTokenSource): HerpConnect | undefined {
        return userConnectorOf(this._connector, source);
    }

    private _app: HerpAppInstance;
    get app() {
        return this._app;
    }

    private _options?: IHerpAppOptions;
    get options() {
        return this._options;
    }

    private _manifest: IAppManifest;
    /** What this app says it is, as read from its manifest.yml. */
    get manifest() {
        return this._manifest;
    }

    private _workdir: string;
    /** The directory the manifest was read from — the app's root, for anything resolving files. */
    get workdir() {
        return this._workdir;
    }

    private _addons: Map<string, HerpAppAddon> = new Map();
    get addons() {
        return this._addons;
    }

    /**
     * Start an app from the manifest in its working directory.
     *
     * `new HerpApp()` is the whole of it: what the app is called, which bundle it owns, what
     * version it is at and what it delivers are all read from `manifest.yml`, so the same facts the
     * core needs are in a file the operator can read instead of compiled into a bundle.
     */
    constructor(options?: IHerpAppOptions) {
        this._options = options;

        const workdir = options?.workdir ?? process.cwd();
        this._workdir = workdir;
        this._manifest = readManifest(workdir);

        // The manifest travels with the installation data, so the core is told what this app is
        // by the same file whichever way it asked — over the endpoint here, or read out of the image
        // before this process ever ran. Nothing downstream has to know which of the two happened.
        // The icon rides along the same way: identity, outside the consented payload — and so do
        // the images the release notes reference, which a review renders instead of ever fetching
        // anything external.
        const delivered = loadInstallationData(this._manifest, workdir);
        const installationData = {
            ...delivered,
            manifest: this._manifest,
            icon: loadAppIcon(this._manifest, workdir),
            releaseImages: loadReleaseImages(this._manifest, workdir, delivered.releases ?? []),
        };

        const appInformation: Omit<IApp, "host" | "port"> = {
            _hid: this._manifest.hid,
            type: "app",
            name: this._manifest.name,
            label: this._manifest.label,
            description: this._manifest.description,
            bundle: this._manifest.bundle,
            version: this._manifest.version,
            endpoints: [],
        };

        // Where this app's own configuration lives — the manifest's word, so the core mounts to
        // the same place. The folder has to exist before the first save: in a container it is the
        // core's bind-mount and is there already, run from a checkout it usually is not.
        const configurationDirectory = Path.resolve(workdir, configurationPathOf(this._manifest));
        Fs.mkdirSync(configurationDirectory, { recursive: true });

        // Create a configuration manager to store connection details, app settings and so on.
        this._configuration = new HerpAppConfiguration<IAppConfiguration<AppConfiguration>>(Path.join(configurationDirectory, CONFIGURATION_FILE), {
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
                publicPort: DEFAULT_PUBLIC_PORT,
            },
            // The core writes only `connection` at install; without this an app reading its own
            // settings on a fresh installation would meet `undefined` instead of its defaults.
            app: {} as AppConfiguration,
        });

        // A core-managed container reaches the herp api at a different address than a locally-run
        // app does: the core injects HERP_API_HOST/HERP_API_PORT (e.g. host.docker.internal for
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

        this._app = new HerpAppInstance(this._connector,
            //@ts-ignore
            {
                // A core-managed container gets its docker-reachable host injected as
                // HERP_APP_HOST, so it self-registers a reachable address automatically (no
                // manual host entry). A dev app started via `pnpm` has no such env and falls
                // back to its configured host (localhost) — working exactly as before this feature.
                host: process.env.HERP_APP_HOST ?? this._configuration.get().server.host,
                port: this._configuration.get().server.port,
                ...appInformation,
            },
        installationData,
        this._configuration.get().server.publicPort,
        // Read at startup like the release images, so a broken readme or docs folder fails here.
        loadAppDocs(this._manifest, workdir));

        // Handle after installation logic like saving api key and secret to config
        this._app.on("installed", (data) => {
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
            confirmDialogText: "Do you really want to restart the app?",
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
     * An app only receives its apiKey/apiSecret with the install callback, so anything
     * calling the api before that is answered with 401. Left unhandled inside a floating
     * promise that ends the process — which means a freshly added managed container dies
     * before it can ever be installed.
     *
     * The callback therefore fires immediately when credentials are already known (restart
     * of an installed app, read from the persisted configuration) and otherwise once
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

        this._app.on("installed", () => run());
    }

    /**
     * The settings an admin set for this app in herp, with the plain value of each secret setting.
     * Read them when you need them: every call asks the core. To act when an admin saves them, use
     * {@link onSettingsChanged}. Keep the values in memory only, never in {@link configuration},
     * because its `save()` writes config.json.
     *
     * @throws AppSettingsError when they cannot be read. `notInstalled` comes before the credentials
     * arrived. The core marks the app installed before it starts the container, so a read in
     * {@link onReady} works already at the first boot.
     */
    public settings<T extends object = Record<string, unknown>>(): Promise<T> {
        return this._app.settings<T>();
    }

    /**
     * Run `handler` each time an admin saves the settings of this app in herp, for example to write a
     * new config for a sidecar into a shared volume. The core sends a signed call that the SDK checks
     * with the app's own api key. It carries no value, so read them in the handler with
     * {@link settings}. The core tells only a running app and does not try again, so read the
     * settings at start as well. A handler that throws is logged and does not reach the core.
     */
    public onSettingsChanged(handler: SettingsChangedHandler): void {
        this._app.onSettingsChanged(handler);
    }

    /**
     * Where the sidecar `name` of this app is reached: its host, its port and a ready url. The core
     * tells the app when it starts the container. Read it when you need it, it does not change while
     * the app runs.
     *
     * @returns undefined when the core did not start the sidecar: an admin switched it off, the
     * core does not run this app, or it runs as a local dev process. Fall back to a setting then.
     * @throws Error when the manifest declares no sidecar with this name
     */
    public sidecar(name: string, env: Readonly<Record<string, string | undefined>> = process.env): ISidecarAddress | undefined {
        if (!this._manifest.sidecars?.some((sidecar) => sidecar.name === name)) {
            throw new Error(`The manifest declares no sidecar "${name}".`);
        }
        return sidecarAddress(name, env);
    }

    public routes(register: (instance: FastifyInstance<RawServerDefault, IncomingMessage, ServerResponse<IncomingMessage>, FastifyBaseLogger, FastifyTypeProvider>) => void) {
        this._app.fastify.register(function (instance, opts, done) {

            register(instance);

            done();
        }, { prefix: this._configuration.get().server.routePrefix ?? "" });
    }

    /**
     * Routes for everything that is not herp — a client on another machine, a mount in a file
     * manager, a webhook someone posts to.
     *
     * They live on a second listener, on `server.publicPort`, and that separation is the point:
     * the core-facing port carries `/install`, which hands out and takes credentials without
     * authenticating, because only the core's network reaches it. Publishing that port to serve an
     * outside client would publish the handover too. This server carries nothing but what is
     * registered here — no install, no health, no tasks — so an operator publishing the port
     * publishes exactly the app's own surface, and nothing of the SDK's.
     *
     * Authentication is the app's own business here; nothing about this port is trusted. Declare
     * the port in the manifest under `ingress` so the operator is asked about it; until they map
     * it, the listener is reachable from the app network only.
     */
    public publicRoutes(register: (instance: FastifyInstance<RawServerDefault, IncomingMessage, ServerResponse<IncomingMessage>, FastifyBaseLogger, FastifyTypeProvider>) => void) {
        this._app.publicFastify.register(function (instance, opts, done) {

            register(instance);

            done();
        });
    }

    public task<Start, Status = Start, Done = Start, Abort = Start> (taskConfiguration: IAppTask): HerpAppTask<Start, Status, Done, Abort> {
        return this._app.task<Start, Status, Done, Abort>(taskConfiguration);
    }

    /** Declare a workflow node this app provides (see HerpAppNode). */
    public node<
        TInputs = Record<string, unknown>,
        TOutputs extends Record<string, unknown> = Record<string, unknown>,
        TConfig = Record<string, unknown>,
    >(nodeConfiguration: IAppNodeConfiguration): HerpAppNode<TInputs, TOutputs, TConfig> {
        return this._app.node<TInputs, TOutputs, TConfig>(nodeConfiguration);
    }

    /**
     * Park a produced file and return the reference a node publishes as its
     * output — the core's Add-asset node fetches the bytes from here, so a
     * document never travels through the persisted job context and the app
     * needs no asset permissions (see HerpAppFiles).
     */
    public file(
        data: Parameters<HerpAppInstance["file"]>[0],
        options: Parameters<HerpAppInstance["file"]>[1],
    ): ReturnType<HerpAppInstance["file"]> {
        return this._app.file(data, options);
    }

    public async addon(addon: HerpAppAddon, options?: Record<string, unknown>) {
        this._addons.set(addon.constructor.name, addon);
        await addon.register(this, options);
    }

    /**
     * Serve a folder of built files under the app's UI root — the widget bundles a
     * `fieldWidgetType` document points at with `source.entry`.
     *
     * The core proxies `/apps/<safeName>/ui/<path>` to `http://<host>:<port>/<path>` for a logged-in
     * user, for GET and HEAD only, and never to the SDK's own routes or the app's tasks and nodes.
     * So a bundle built to `<root>/price.js` and served with the default prefix is
     * loaded by the web app as `/apps/<safeName>/ui/widgets/price.js`, matching
     * `source.entry: widgets/price.js`. Files are served with an ETag and no max-age, so a rebuild
     * shows up on the next reload.
     */
    public async static(options: { root: string; prefix?: string }): Promise<void> {
        const prefix = (options.prefix ?? "/widgets").replace(/\/?$/, "/");
        const root = Path.isAbsolute(options.root) ? options.root : Path.join(this.workdir, options.root);
        const { default: FastifyStatic } = await import("@fastify/static");
        await this._app.fastify.register(FastifyStatic, {
            root,
            prefix,
            decorateReply: false,
            cacheControl: true,
            maxAge: 0,
            etag: true,
            index: false,
        });
    }

}
