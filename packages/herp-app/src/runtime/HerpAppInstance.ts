import type { IApp, IAppDocsDelivery, IAppInstallationData, IAppInstallationResponse, IAppNodeConfiguration, IAppNodeRequest, IAppPaletteEntryConfiguration, IAppPaletteEntryEndpoint, IAppSettingsChanged, IAppTask } from "herp-types";
import type { IAppBlocks, IDocumentTypeEntry } from "herp-blocks";
import { appBlocksIssues, appBlocksOf } from "herp-blocks";
import HerpConnect from "herp-connect";
import HerpAppConfiguration from "./HerpAppConfiguration.js";
import HerpAppTask from "./HerpAppTask.js";
import HerpAppNode from "./HerpAppNode.js";
import HerpAppFiles from "./HerpAppFiles.js";
import { readOwnSettings } from "../core/appSettings.js";
import { registerInstallRoutes } from "./installRoutes.js";
import { isValidPaletteCommand, isValidPaletteWeight, isValidWidgetEntry } from "herp-types/utils";
import Fastify, { type FastifyBaseLogger, type FastifyInstance, type FastifyTypeProviderDefault } from "fastify";
import type { IncomingMessage, Server, ServerResponse } from "http";

/**
 * @file The running app.
 * It holds the core-facing server with `/health`, files, tasks and nodes, the entries of the
 * search palette, and the optional public server for everything that is not herp. It registers the
 * app at the core, with its endpoints and the document types it renders, reads the app's own
 * settings (see core/appSettings.ts) and runs the settings-changed handlers.
 * The install routes are in installRoutes.ts.
 */

/** What a handler of {@link HerpAppInstance.onSettingsChanged} gets: which app and when, no value. */
export type SettingsChangedHandler = (event: IAppSettingsChanged) => void | Promise<void>;

type EventListener = {
    installed: (data: IAppInstallationResponse) => void,
    settingsChanged: SettingsChangedHandler,
}

export { HerpAppConfiguration };

/**
 * The port an app serves the outside world on, when it does not say otherwise.
 *
 * A different range from the core-facing 6100 on purpose: the two are told apart at a glance, in a
 * firewall rule as much as in a log line, and no off-by-one turns the internal port into the
 * published one. An app that serves nobody outside never opens it at all.
 */
export const DEFAULT_PUBLIC_PORT = 7100;


export default class HerpAppInstance {

    private _fastify: FastifyInstance<Server<typeof IncomingMessage, typeof ServerResponse>, IncomingMessage, ServerResponse<IncomingMessage>, FastifyBaseLogger, FastifyTypeProviderDefault>;
    get fastify() {
        return this._fastify;
    }

    private _publicFastify?: FastifyInstance<Server<typeof IncomingMessage, typeof ServerResponse>, IncomingMessage, ServerResponse<IncomingMessage>, FastifyBaseLogger, FastifyTypeProviderDefault>;
    /**
     * The listener for everything that is NOT herp — created the moment an app first asks for it.
     *
     * A second server rather than a second prefix, because the two differ in who may reach them.
     * The listener above is the core's: it carries `/install`, which hands over credentials and is
     * unauthenticated because only the core's own network can reach it. Publishing that port to
     * satisfy a backup client would publish the handover with it. So an app that serves the outside
     * serves it here, on its own port — the one its manifest declares as ingress and an operator
     * maps — and this server carries nothing but what the author registered on it.
     */
    get publicFastify() {
        if (!this._publicFastify) {
            this._publicFastify = Fastify({
                logger: false,
                pluginTimeout: 60000,
            });
        }
        return this._publicFastify;
    }

    /** Whether anything was registered on the public listener — nothing is started otherwise. */
    get hasPublicRoutes(): boolean {
        return this._publicFastify !== undefined;
    }

    private _eventListeners: {
        [K in keyof EventListener]?: Array<EventListener[K]>;
     } = {
        installed: [],
        settingsChanged: [],
    }

    private _tasks: HerpAppTask<unknown>[] = [];

    private _nodes: HerpAppNode[] = [];

    /** The document types the app renders (herp-blocks), in the order they were declared. */
    private _documentTypes: IDocumentTypeEntry[] = [];
    private _paletteEntries: IAppPaletteEntryEndpoint[] = [];

    private _files: HerpAppFiles;

    /** Park files for the core to fetch — see {@link HerpAppFiles}. */
    get files(): HerpAppFiles {
        return this._files;
    }

    get config() {
        return this._config;
    }



    constructor(
        private _connector: HerpConnect,
        private _config: IApp,
        private _installationData: IAppInstallationData,
        private _publicPort?: number,
        private _docs: IAppDocsDelivery = { images: [] },
    ) {
        this._fastify = Fastify({
            logger: false,
            pluginTimeout: 60000,
        });

        // Before anything can start the server: the file route has to exist
        // when fastify freezes its routing (see HerpAppFiles).
        this._files = new HerpAppFiles(this);

        // What the core calls to install the app and to say that its settings were saved.
        registerInstallRoutes(this._fastify, {
            connector: this._connector,
            config: this._config,
            installationData: this._installationData,
            docs: this._docs,
            onInstalled: (data) => this._emit("installed", data),
            onSettingsChanged: (event) => this._runSettingsChanged(event),
        });

        // Auto-registered health probe. Every app built on
        // HerpApp answers GET /health with a small liveness payload
        // so herp can show an online indicator without the app
        // author wiring anything up.
        this._fastify.get('/health', (req, res) => {
            res.send({
                status: "ok",
                name: this._config.name,
                version: this._config.version,
                uptime: process.uptime(),
                timestamp: new Date().toISOString(),
            });
        });
    }

    /**
     * Run `handler` each time the core says an admin saved the settings of this app, for example to
     * write a new config for a sidecar. The event carries no value. Read the values with
     * {@link settings}. The core only tells a running app and does not try again, so read the
     * settings at start as well. A handler that throws is logged. It never reaches the core.
     */
    public onSettingsChanged(handler: SettingsChangedHandler): void {
        this.on("settingsChanged", handler);
    }

    /** Run every settings handler on its own. One that fails does not stop the next. */
    private _runSettingsChanged(event: IAppSettingsChanged): void {
        for (const handler of [...this._eventListeners.settingsChanged ?? []]) {
            Promise.resolve()
                .then(() => handler(event))
                .catch((error: unknown) => console.error("A settings changed handler failed:", error));
        }
    }


    /**
     * register the app information to herp
     * @returns 
     */
    public async register() {
        const taskEndpoints = this._tasks.map((t) => ({
                    task: t.configuration,
                }));
        const nodeEndpoints = this._nodes.map((n) => ({
                    node: n.endpoint,
                }));
        const paletteEntryEndpoints = this._paletteEntries.map((paletteEntry) => ({ paletteEntry }));
        const registration: IApp = {
            ...this._config,
            _hid: this._config._hid,
            type: "app",
            endpoints: [
                ...this._config.endpoints ?? [],
                ...taskEndpoints,
                ...nodeEndpoints,
                ...paletteEntryEndpoints,
            ],
            // Always sent, also when it is empty: only then the core takes back what an earlier
            // version of the app registered.
            blocks: appBlocksOf(this._documentTypes),
        };

        try {
            const result = await this._connector.rest.post("/apps/register", registration, {authentication: false});
        } catch (e) {
            if ((e as { response?: { status?: number } } | undefined)?.response?.status === 409) {
                console.log(`Registration already done for ${registration.name}`);
                return;
            }
            console.error(`Registration of App ${registration.name} failed`, e);
        }
    }

    public async start() {
        console.log("Fastify Config ", this._config);
        await this._fastify.listen({ port: this._config.port, host: '0.0.0.0'});

        // Only if the app actually serves the outside. An app that registered no public route
        // opens no second port, so nothing of it can be published by accident.
        if (this._publicFastify) {
            const publicPort = this._publicPort ?? DEFAULT_PUBLIC_PORT;
            await this._publicFastify.listen({ port: publicPort, host: '0.0.0.0' });
            console.log("Public server listening on port", publicPort);
        }

        await this.register();
        console.log("Server listening on port", this._config.port);
        
        this.on("installed", (data) => {
            console.log("data", data.installed)
        })
    }

    public on<N extends keyof EventListener>(eventName: N, callback: EventListener[N]): void {
        if (!this._eventListeners[eventName]) {
      this._eventListeners[eventName] = [];
    }
    this._eventListeners[eventName]!.push(callback);
    }

    public off<N extends keyof EventListener>(eventName: N, callback: EventListener[N]): void {
        const listeners = this._eventListeners[eventName];
        if (!listeners) return;
        const index = listeners.findIndex(cb => cb === callback);
        if (index !== -1) {
        listeners.splice(index, 1);
        }
    }

    private _emit<K extends keyof EventListener>(eventName: K, ...args: Parameters<EventListener[K]>): void {
        const listeners = this._eventListeners[eventName];
        if (!listeners) return;
        for (const listener of listeners as Array<(...args: Parameters<EventListener[K]>) => void>) {
            listener(...args);
        }
    }

    public task<Start, Status = Start, Done = Start, Abort = Start> (taskConfiguration: IAppTask): HerpAppTask<Start, Status, Done, Abort> {
        const task = new HerpAppTask<Start, Status, Done, Abort>(taskConfiguration, this);
        this._tasks.push(task);
        return task;
    }

    /** Declare a workflow node this app provides — route, engine
     *  protocol and registration are wired by {@link HerpAppNode};
     *  authors only implement `onExecute`. */
    public node<
        TInputs = Record<string, unknown>,
        TOutputs extends Record<string, unknown> = Record<string, unknown>,
        TConfig = Record<string, unknown>,
    >(nodeConfiguration: IAppNodeConfiguration): HerpAppNode<TInputs, TOutputs, TConfig> {
        const node = new HerpAppNode<TInputs, TOutputs, TConfig>(nodeConfiguration, this);
        this._nodes.push(node as unknown as HerpAppNode);
        return node;
    }

    /**
     * Declare a document type this app renders with herp-blocks: the blocks its renderer draws
     * and what the renderer can do (see `defineDocumentType` in herp-blocks). The core gets it
     * with the registration and offers it under /api/blocks/documentTypes once the app is
     * installed. The name starts with the name of the app: `<app name>/<name>`.
     *
     * @throws Error for what the core would refuse at the registration: a name or an own block
     * that does not carry the name of this app, a name or a hid used twice, one block name for two
     * different blocks. So it fails when the app starts and not later.
     */
    public documentType<D extends IDocumentTypeEntry>(documentType: D): D {
        const declared = [...this._documentTypes, documentType];
        // Packed and checked the way it reaches the core, as plain JSON.
        const packed = JSON.parse(JSON.stringify(appBlocksOf(declared))) as IAppBlocks;
        const issues = appBlocksIssues(packed, this._config.name);
        if (issues.length > 0) {
            throw new Error(`Document type "${documentType.name}" cannot be declared: ${issues.join("; ")}`);
        }
        this._documentTypes = declared;
        return documentType;
    }

    /**
     * Declare an entry of the search palette (Cmd+K) that opens a panel of this app inside the
     * palette. The panel is a widget bundle the app serves with `static()`, at `entry` under its UI
     * root. The entry travels with the registration, so declare it before `start()`.
     *
     * An optional `command` (`note`) lists the entry in the palette after a `/` (`/note`). An optional
     * `weight` (0 to 800, default 500; higher lists higher) places it among the other hits.
     *
     * @throws Error when the name, the label or the entry is empty, the entry leaves the UI root, the
     * command is no short lowercase word, the weight is no whole number from 0 to 800, or the name
     * or the command is used twice
     */
    public paletteEntry(configuration: IAppPaletteEntryConfiguration): void {
        if (!configuration.name) {
            throw new Error("A palette entry needs a name.");
        }
        if (!configuration.label) {
            throw new Error(`The palette entry "${configuration.name}" needs a label.`);
        }
        if (!configuration.entry) {
            throw new Error(`The palette entry "${configuration.name}" needs an entry, the path of its bundle.`);
        }
        if (!isValidWidgetEntry(configuration.entry)) {
            throw new Error(`The palette entry "${configuration.name}": "${configuration.entry}" must be a path inside the app's UI root, `
                + `made of letters, digits, ".", "_", "-" and single slashes, with no "." or ".." segment.`);
        }
        if (this._paletteEntries.some((entry) => entry.name === configuration.name)) {
            throw new Error(`The palette entry "${configuration.name}" is declared twice.`);
        }
        const { command } = configuration;
        if (command !== undefined && !isValidPaletteCommand(command)) {
            throw new Error(`The palette entry "${configuration.name}": the command "${command}" must be a short lowercase word `
                + `(a letter, then letters, digits and "-", at most 24).`);
        }
        if (configuration.weight !== undefined && !isValidPaletteWeight(configuration.weight)) {
            throw new Error(`The palette entry "${configuration.name}": the weight ${configuration.weight} must be a whole number from 0 to 800.`);
        }
        if (command !== undefined && this._paletteEntries.some((entry) => entry.command === command)) {
            throw new Error(`The palette entry "${configuration.name}": the command "${command}" is used by another entry.`);
        }
        this._paletteEntries.push({ ...configuration });
    }

    /**
     * Park a produced file and return the reference a node publishes as its
     * output — `return { outputs: { pdf: await app.file(buffer, {...}) } }`.
     * The bytes stay here until the core's Add-asset node fetches them, so
     * the job context carries a handle instead of a document.
     */
    public file(data: Parameters<HerpAppFiles["park"]>[0], options: Parameters<HerpAppFiles["park"]>[1]) {
        return this.files.park(data, options);
    }

    /**
     * The settings an admin set for this app in herp, with the plain value of each secret setting.
     * Read from the core on every call (past the GET cache) and never kept here, so call it when you
     * need the values. Keep them in memory only and never put them into the configuration: its
     * `save()` writes them to config.json.
     *
     * @throws AppSettingsError when they cannot be read, `notInstalled` before the credentials arrived.
     */
    public settings<T extends object = Record<string, unknown>>(): Promise<T> {
        return readOwnSettings<T>(this._connector);
    }

    /** Signed resume POST completing an async node execution (see
     *  HerpAppNode.complete). Kept on the instance so the connector
     *  stays private. */
    public async resumeWorkflowJob(callback: IAppNodeRequest["callback"], outputs: Record<string, unknown>): Promise<void> {
        await this._connector.rest.post(`/workflows/jobs/${callback.jobId}/resume`, {
            token: callback.token,
            payload: outputs,
        });
    }
}