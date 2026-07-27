import type { IMicroservice, IServiceInstallationData, IServiceInstallationResponse, IServiceNodeConfiguration, IServiceNodeRequest, IServiceTask } from "herp-types";
import HerpConnect from "herp-connect";
import HerpServiceConfiguration from "./HerpServiceConfiguration.js";
import HerpServiceTask from "./HerpServiceTask.js";
import HerpServiceNode from "./HerpServiceNode.js";
import Fastify, { type FastifyBaseLogger, type FastifyInstance, type FastifyTypeProviderDefault } from "fastify";
import type { IncomingMessage, Server, ServerResponse } from "http";

type EventListener = {
    installed: (data: IServiceInstallationResponse) => void,
}

export { HerpServiceConfiguration };


export default class HerpServiceInstance {

    private _fastify: FastifyInstance<Server<typeof IncomingMessage, typeof ServerResponse>, IncomingMessage, ServerResponse<IncomingMessage>, FastifyBaseLogger, FastifyTypeProviderDefault>;
    get fastify() {
        return this._fastify;
    }

    private _eventListeners: {
        [K in keyof EventListener]?: Array<EventListener[K]>;
     } = {
        installed: [],
    }

    private _tasks: HerpServiceTask<unknown>[] = [];

    private _nodes: HerpServiceNode[] = [];

    get config() {
        return this._config;
    }



    constructor(private _connector: HerpConnect, private _config: IMicroservice, private _installationData: IServiceInstallationData) {
        this._fastify = Fastify({
            logger: false,
            pluginTimeout: 60000,
        });

        this._fastify.get('/install', (req, res) => {
            res.send(this._installationData);
        });

        // Auto-registered health probe. Every service built on
        // HerpService answers GET /health with a small liveness payload
        // so herp can show an online indicator without the service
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

        this._fastify.post<{Body: IServiceInstallationResponse}>('/install', (req, res) => {
            const data = req.body;

            this._connector.config.apiKey = data.apiKey;
            this._connector.config.apiSecret = data.apiSecret;

            this._emit("installed", data);
            res.send({});
        });
    }


    /**
     * register the service information to herp
     * @returns 
     */
    public async register() {
        const taskEndpoints = this._tasks.map((t) => ({
                    task: t.configuration,
                }));
        const nodeEndpoints = this._nodes.map((n) => ({
                    node: n.endpoint,
                }));
        const registration: IMicroservice = {
            ...this._config,
            _hid: this._config._hid,
            type: "microservice",
            endpoints: [
                ...this._config.endpoints ?? [],
                ...taskEndpoints,
                ...nodeEndpoints,
            ]
        };

        try {
            const result = await this._connector.rest.post("/services/register", registration, {authentication: false});
        } catch (e: any) {
            if (e.response?.status === 409) {
                console.log(`Registration already done for ${registration.name}`);
                return;
            }
            console.error(`Registration of Microservice ${registration.name} failed`, e);
        }
    }

    public async start() {
        console.log("Fastify Config ", this._config);
        await this._fastify.listen({ port: this._config.port, host: '0.0.0.0'});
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

    public task<Start, Status = Start, Done = Start, Abort = Start> (taskConfiguration: IServiceTask): HerpServiceTask<Start, Status, Done, Abort> {
        const task = new HerpServiceTask<Start, Status, Done, Abort>(taskConfiguration, this);
        this._tasks.push(task);
        return task;
    }

    /** Declare a workflow node this service provides — route, engine
     *  protocol and registration are wired by {@link HerpServiceNode};
     *  authors only implement `onExecute`. */
    public node<
        TInputs = Record<string, unknown>,
        TOutputs extends Record<string, unknown> = Record<string, unknown>,
        TConfig = Record<string, unknown>,
    >(nodeConfiguration: IServiceNodeConfiguration): HerpServiceNode<TInputs, TOutputs, TConfig> {
        const node = new HerpServiceNode<TInputs, TOutputs, TConfig>(nodeConfiguration, this);
        this._nodes.push(node as unknown as HerpServiceNode);
        return node;
    }

    /** Signed resume POST completing an async node execution (see
     *  HerpServiceNode.complete). Kept on the instance so the connector
     *  stays private. */
    public async resumeWorkflowJob(callback: IServiceNodeRequest["callback"], outputs: Record<string, unknown>): Promise<void> {
        await this._connector.rest.post(`/workflows/jobs/${callback.jobId}/resume`, {
            token: callback.token,
            payload: outputs,
        });
    }
}