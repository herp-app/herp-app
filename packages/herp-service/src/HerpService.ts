import { IMicroservice, IPermission, IServiceInstallationData, IServiceTask } from "herp-types";
import HerpConnect, { ConnectionDetails } from "herp-connect";
import HerpServiceConfiguration from "./HerpServiceConfiguration";
import HerpServiceInstance from "./HerpServiceInstance";
import * as Path from 'path';
import { FastifyBaseLogger, FastifyInstance, FastifyTypeProvider, RawServerDefault } from "fastify";
import { IncomingMessage, ServerResponse } from "http";
import HerpServiceTask from "./HerpServiceTask";

export { HerpServiceConfiguration, HerpServiceInstance };

export interface IServiceConfiguration<C = {}> {
    connection: ConnectionDetails;
    server: {
      port: number;
      host: string;
      routePrefix?: string;
    }
    service: {
        id: string;
    } & C
}

export interface IHerpServiceOptions {
    configurationPath?: string  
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

    constructor(serviceInformation: Omit<IMicroservice, "host" | "port">, installationData: IServiceInstallationData, options?: IHerpServiceOptions) {
        this._options = options;

        // Create a configuration manager to store connection details, microservice settings and so on.
        this._configuration = new HerpServiceConfiguration<IServiceConfiguration<ServiceConfiguration>>(options?.configurationPath ?? Path.join(__dirname, `config${process.env.NODE_ENV ? "." + process.env.NODE_ENV : ""}.json`,), {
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

        this._connector = new HerpConnect(this._configuration.get().connection);

        this._service = new HerpServiceInstance(this._connector, 
            //@ts-ignore
            {
                host: this._configuration.get().server.host,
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

}