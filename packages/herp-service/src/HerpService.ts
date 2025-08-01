import { IMicroservice, IPermission } from "herp-types";
import HerpConnect from "../../herp-connect/src/HerpConnect";
import Fastify, { FastifyInstance } from 'fastify';

export interface IServiceInstallationData {
    configurations?: Array<
        {
            [key: string]: any;
            type: string;
            name: string;
        }
    >,
    permissions?: Array<Omit<IPermission, "_hid">>;
}

export interface IServiceInstallationResponse {
    installed: boolean;
    user: string;
    password: string;
    apiKey: string;
    apiSecret: string;
}

type EventListener = {
    installed: (data: IServiceInstallationResponse) => void,
}


export default class HerpService {

    private _fastify: FastifyInstance;
    get fastify() {
        return this._fastify;
    }

    private _eventListeners: {
        [K in keyof EventListener]?: Array<EventListener[K]>;
     } = {
        installed: [],
    }

    constructor(private _connector: HerpConnect, private _config: IMicroservice, private _installationData: IServiceInstallationData) {

        this._fastify = Fastify({
            logger: false,
            pluginTimeout: 60000,
        });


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

    public async register() {
        const registration: IMicroservice = {
            ...this._config,
            _hid: this._config._hid,
            type: "microservice",
        };

        try {
            await this._connector.rest.post("/services/register", registration, {authentication: false});
        } catch (e: any) {
            if (e.response.data.message.match(/already exists/gi)) {
                return;
            }
            console.error(`Registration of Microservice ${registration.name} failed`, e);
        }
    }

    public start() {
        this._fastify.listen({ port: this._config.port, host: '0.0.0.0'}, async (err, address) => {
            if (err) { throw err; }

            this._fastify.log.info(`server listening on ${address}`);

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
}