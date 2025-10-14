import type { IMicroservice, IServiceInstallationData, IServiceInstallationResponse, IServiceTask } from "herp-types";
import HerpConnect from "herp-connect";
import HerpServiceConfiguration from "./HerpServiceConfiguration.js";
import HerpServiceTask from "./HerpServiceTask.js";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";

type EventListener = {
    installed: (data: IServiceInstallationResponse) => void,
}

export { HerpServiceConfiguration };


export default class HerpServiceInstance {

    private _fastify: FastifyInstance;
    get fastify() {
        return this._fastify;
    }

    private _eventListeners: {
        [K in keyof EventListener]?: Array<EventListener[K]>;
     } = {
        installed: [],
    }

    private _tasks: HerpServiceTask<unknown>[] = [];

    get config() {
        return this._config;
    }



    constructor(private _connector: HerpConnect, private _config: IMicroservice, private _installationData: IServiceInstallationData) {
        const fastify = Fastify({
            logger: true,
            pluginTimeout: 60000,
        });

        this._fastify = fastify;


        this._fastify.get('/install', (req, res) => {
            res.send(this._installationData);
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
        const registration: IMicroservice = {
            ...this._config,
            _hid: this._config._hid,
            type: "microservice",
            endpoints: [
                ...this._config.endpoints ?? [],
                ...taskEndpoints,
            ]
        };

        try {
            const result = await this._connector.rest.post("/services/register", registration, {authentication: false});
            console.log("Registered service to herp.", registration, result);
        } catch (e: any) {
            if (e.response?.data?.message.match(/already exists/gi)) {
                console.log("Service is registered");
                return;
            }
            console.error(`Registration of Microservice ${registration.name} failed`, e);
        }
    }

    public start() {
        this._fastify.listen({ port: this._config.port, host: '0.0.0.0'}, async (err, address) => {
            if (err) { throw err; }

            console.log(`server listening on ${address}`);

            await this.register();
        });
        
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
}