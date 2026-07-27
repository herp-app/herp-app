import type { IMicroservice } from './Microservice.js';
import type { IListResponse, IListSort } from '../utils/query/IQuery.js';
import type { IPermission } from '../permissions/Permission.js';
import type { IMicroserviceTaskResponse, IServiceHealth, IMicroserviceHealthStatus, IServiceMigration } from 'herp-types';
import ConfigurationService from '../configurations/ConfigurationService.js';
import { setConfiguration } from '../configurations/ConfigurationUtils.js';
import _ from 'lodash';
import Microservice from './Microservice.js';
import MicroserviceSchema from './MicroserviceSchema.js';
import Bcrypt from 'bcryptjs';
import * as Generator from 'generate-password';
import ConfigurationDAO from '../configurations/ConfigurationDAO.js';
import Axios from 'axios';
import ServiceError from './ServiceError.js';
import DataError from '../systemLogMessages/DataError.js';
import { MicroserviceInstallSchema } from './MicroserviceInstallSchema.js';
import UserService from '../user/UserService.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import { consoleError } from '../utils/helper.js';
import { buildQueryParameters } from '../utils/query/QueryUtils.js';
import { Query } from 'mingo';
import Filter from '../filters/Filter.js';
import ContentService from '../content/ContentService.js';
import { applyServiceMigrations } from './applyServiceMigrations.js';
// Deferred use only (called inside methods) — the import cycle
// NodeTypeService → MicroserviceService is safe at module evaluation time.
import NodeTypeService from '../workflows/engine/NodeTypeService.js';

export interface IMicroserviceInstallation {
    configurations: Array<{
        type: string;
        name: string;
    }>;
    permissions: Array<IPermission>;
    migrations?: Array<IServiceMigration>;
}

/**
 * microservice singleton to work with microservices
 *
 * @class MicroserviceService
 */
class MicroserviceService {
    private static instance: MicroserviceService;

    private _microservices: Array<Microservice> = [];

    public static getInstance(): MicroserviceService {
        if (!MicroserviceService.instance) {
            MicroserviceService.instance = new MicroserviceService();
        }

        return MicroserviceService.instance;
    }

    public async init() {
        // Load microservices from configurations
        const configurationService = ConfigurationService.getInstance();
        const configMicroservice = await configurationService.getConfigurationsByType('microservice');
        for (const configuration of configMicroservice) {
            await setConfiguration<IMicroservice, MicroserviceSchema, Microservice>(
                configuration as IMicroservice,
                new MicroserviceSchema(),
                this._microservices,
                microservice => microservice.name === (configuration as IMicroservice).name && microservice.bundle.toString() === (configuration as IMicroservice).bundle.toString(),
            );
        }
    }

    private _installationChecksum(configuration: IMicroserviceInstallation) {
        return Bcrypt.hashSync(JSON.stringify(configuration));
    }

    private _getMicroserviceById(id: string): Microservice {
        const result = this._microservices.find((microserviceOfList) => microserviceOfList._hid.toString() === id.toString());
        if (!result) {
            throw new ServiceError('badData', 'This microservice is not yet registered.');
        }
         return result;
    }

    private async _requestInstallation(microservice: Microservice) {
        // make request to microservice about installation
        const response = await Axios.get<IMicroserviceInstallation>(`http://${microservice.host}:${microservice.port}/install`).catch((e) => {
            throw new ServiceError('noConnection', "no connection to service");
        });

        // check if response is valid
        if (!response.data) {
            throw new ServiceError('badData', JSON.stringify(response));
        }

        const valid = MicroserviceInstallSchema.validate(response.data);
        if (valid.error) {
            throw new ServiceError('badData', valid.error.annotate());
        }
        return response.data;
    }

    /**
     * Returns all registered microservices
     *
     * @return {*}  {Array<Microservice>}
     * @memberof MicroserviceService
     */
    public getMicroservices(args?: { limit?: number; skip?: number; sort?: IListSort; filter: Filter; }): IListResponse<Microservice> {
        if (args) {
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            const query = new Query(filter.fields);
            // _values now holds primitive hid strings — mingo's `$eq`
            // matches directly, no JSON roundtrip needed.
            const docs = this._microservices.map(e => e.values);
            const count = query.find(docs).count();

            const byHid = new Map<string, Microservice>();
            for (const m of this._microservices) byHid.set(m._hid.toString(), m);

            const sorted = query.find<IMicroservice>(docs)
                .sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit)
                .all();

            const data: Microservice[] = [];
            for (const raw of sorted) {
                if (!raw?._hid) continue;
                const m = byHid.get(String(raw._hid));
                if (m) data.push(m);
            }

            return { data, length: count };
        }

        return {
            data: this._microservices,
            length: this._microservices.length,
        };
    }

    /**
     * register a new microservice in the system
     *
     * @param {IMicroservice} microserviceConfiguration
     * @return {*}
     * @memberof MicroserviceService
     */
    public async registerMicroservice(microserviceConfiguration: IMicroservice) {
        const schema = new MicroserviceSchema();
        schema.forbidField("installed");
        schema.forbidField("installationChecksum");
        const newMicroservice = schema.build(microserviceConfiguration);

        const existingMicroserviceArrayIndex = this._microservices.findIndex(
            (microservice) =>
                microservice.name === microserviceConfiguration.name && microservice.bundle.toString() === microserviceConfiguration.bundle,
        ); // name property has to be unique

        if (existingMicroserviceArrayIndex < 0) {
            this._microservices.push(newMicroservice);
            await ConfigurationDAO.getInstance().set(newMicroservice.values);
            return newMicroservice;
        } else {
            throw new DataError({
                message: `The microservice ${newMicroservice.name} can not be created. The microservice already exists.`,
                readableOnUi: true,
                variant: "warning",
            });
        }
    }

    /**
     * returns all information's of an installation process
     *
     * @param {string} id identification of an registered microservice
     * @return {*}  {Microservice}
     * @memberof MicroserviceService
     */
    public async getInstallInfo(id: string) {
        const microservice = this._getMicroserviceById(id);

        const result = await this._requestInstallation(microservice);

        const newMicroservice = microservice.values;
        newMicroservice.installationChecksum = this._installationChecksum(result);

        await setConfiguration<IMicroservice, MicroserviceSchema, Microservice>(
            newMicroservice,
            new MicroserviceSchema(),
            this._microservices,
            ms => ms.name === newMicroservice.name && ms.bundle.toString() === newMicroservice.bundle.toString(),
        );

        const changedMicroservice = microservice.schema.build(newMicroservice, microservice.values);
        await ConfigurationDAO.getInstance().set(changedMicroservice.values);
        return result;
    }

    /**
     * installs a registered microservice
     *
     * @param {string} id
     * @return {*}  {Microservice}
     * @memberof MicroserviceService
     */
    public async installMicroservice(id: string) {
        const microservice = this._getMicroserviceById(id);
        const response = await this._requestInstallation(microservice);

        if (!microservice.installationChecksum) {
            throw new ServiceError('noPreinstallCheck', 'The installation was not checked before. Please get install information first.');
        }
        
        if (microservice.installed) {
            throw new ServiceError('alreadyInstalled', 'Microservice already installed!');
        }

        // Check if installation configuration is still the same
        if (!Bcrypt.compareSync(JSON.stringify(response), microservice.installationChecksum)) {
            throw new ServiceError('invalidChecksum', 'The installation configuration is not the same transmitted via getInstallInfo');
        }

        // Create a user with permissions, for the microservice
        const microServiceUserEmail: string = microservice.name + '@herp.app';
        const microServiceUserPassword: string = Generator.generate({ length: 32, strict: true, numbers: true, symbols: true });
        const microServiceApiSecret: string = Generator.generate({ length: 12, strict: true, numbers: true, symbols: false });
        
        const userId = new HerpId('Content__system__users');

        try {

            await UserService.getInstance().createUser(
                {
                    _hid: userId.toString(),
                    email: microServiceUserEmail,
                    password: microServiceUserPassword,
                    realName: microservice.name,
                    username: microservice.name,
                    language: 'en',
                    roles: [],
                    userType: ["service"],
                },
                {
                    creatorUserId: userId.toString(),
                    permissions: response.permissions ? response.permissions : [],
                },
            );
        } catch (error) {
            throw new ServiceError('badData', `User could not be created: \n ${error}`);
        }

        // Create an API Key for the microservice
        const schema = ContentService.getInstance().getContentSchemaByName("Bundle.60225c7f7b6d3248e45a5f00", "userApiKeys");

        let contentToCreate = schema.build({
            label: `${microservice.name} API Access`,
            secret: microServiceApiSecret,
            createdBy: userId, 
            updatedBy: userId, 
            createdAt: new Date(), 
            updatedAt: new Date(), 
        });
        const apiKey = await ContentService.getInstance().create(contentToCreate);

        // set installed flag to prevent reinstalling
        const newMicroservice = microservice.values;
        newMicroservice.installed = true;

        const changedMicroservice = microservice.schema.build(newMicroservice, microservice.values);
        
        // save in memory
        const microserviceIndex = this._microservices.findIndex((microserviceOfList) => microserviceOfList._hid.toString() === id.toString());
        if (microserviceIndex >= 0) {
            this._microservices[microserviceIndex] = changedMicroservice;
        }

        // save to configuration
        await ConfigurationDAO.getInstance().set(changedMicroservice.values);

        // go through configurations and apply them to the system
        if (response.configurations) {
            for (const configuration of response.configurations) {
                try {
                    await ConfigurationService.getInstance().saveConfiguration(configuration);
                } catch (e) {
                    consoleError('Configuration not writable', e.message);
                }
            }
        }

        // apply the service's shipped ensure migrations (merge into the versioned config folder,
        // tracked and idempotent) — the sanctioned config-delivery path
        await applyServiceMigrations(microservice.name, response.migrations);

        // send connection credentials to microservice if implemented
        const responseToService = {
            installed: true,
            user: microServiceUserEmail,
            password: microServiceUserPassword,
            apiKey: apiKey._hid.toString().replace("Content__system__userApiKeys.", ""),
            apiSecret: apiKey.values.secret,
        };
        try {
            await Axios.post(`http://${microservice.host}:${microservice.port}/install`, responseToService);
        } catch (e) {
            // do nothing here. if microservice has this endpoint not registered than it is also fine.
        }

        // Make the service's workflow node types available immediately —
        // registration is idempotent and refreshes already known service
        // node ids (host/port/schemas) with the current endpoint contract.
        NodeTypeService.getInstance().registerServiceNodeTypes();

        return responseToService;
    }

    /**
     * Returns a microservice with a specific id
     *
     * @return {*}  {Array<Microservice>}
     * @memberof MicroserviceService
     */
    getMicroserviceById(id: string): Microservice {
        return this._microservices.find(microservice => microservice._hid.toString() === id);
    }


    /**
     * gets status information from a task of a service
     *
     * @param {string} id identification of an registered microservice
     * @return {*}  {Microservice}
     * @memberof MicroserviceService
     */
    public async getTaskStatus(id: string, taskName: string): Promise<IMicroserviceTaskResponse<any>> {
        const microservice = this._getMicroserviceById(id);
        const endpoints = (microservice.endpoints ?? []) as Array<{ task?: { name: string; path: string } }>;
        const task = endpoints.find(e => e.task && e.task.name === taskName);

        // A status poll is a soft request: the UI checks every task when
        // the manage page opens. An unknown task, an instant task with no
        // status route, or an offline service are all "nothing running"
        // here — return done:true instead of throwing, so the poll never
        // surfaces a 500 the user sees as an error toast. Genuine offline
        // is reported by the dedicated health probe instead.
        if (!task?.task?.path) {
            return { data: undefined, done: true };
        }

        try {
            const response = await Axios.get<IMicroserviceTaskResponse<any>>(
                `http://${microservice.host}:${microservice.port}${task.task.path}`,
                { timeout: 5000 },
            );
            return response.data;
        } catch (e) {
            return { data: undefined, done: true };
        }
    }

    /**
     * starts a task of a microservice
     *
     * @param {string} id identification of an registered service
     * @return {*}  {Microservice}
     * @memberof MicroserviceService
     */
    public async startTask(id: string, taskName: string): Promise<IMicroserviceTaskResponse<any>> {
        const microservice = this._getMicroserviceById(id);
        const task = microservice.endpoints.find(e => e.task && e.task.name === taskName);

        const response = await Axios.post<IMicroserviceTaskResponse<any>>(`http://${microservice.host}:${microservice.port}${task.task.path}`, {}).catch((e) => {
            throw new ServiceError('noConnection', "no connection to service");
        });

        return response.data;
    }

    /**
     * On-demand liveness probe. Pings the service's auto-registered
     * GET /health and reports whether it answered. Never throws on a
     * dead service — an offline result is a normal answer here, so the
     * caller (UI indicator) gets a structured `{online:false, message}`
     * instead of an error to render.
     *
     * @param {string} id identification of a registered microservice
     */
    public async checkHealth(id: string): Promise<IMicroserviceHealthStatus> {
        const microservice = this._getMicroserviceById(id);
        const checkedAt = new Date().toISOString();

        try {
            const response = await Axios.get<IServiceHealth>(
                `http://${microservice.host}:${microservice.port}/health`,
                { timeout: 5000 },
            );
            return { online: true, health: response.data, checkedAt };
        } catch (e) {
            const message = e instanceof Error ? e.message : "Service did not respond";
            return { online: false, message, checkedAt };
        }
    }
}

// Singleton export
export default MicroserviceService;
