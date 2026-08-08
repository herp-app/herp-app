import type { IMicroservice } from '../system/microservices/Microservice.js';
import type { ISchema } from '../system/schemas/ISchema.js';
import type { IListResponse, IListSort } from '../system/utils/query/IQuery.js';
import type { IFilter } from '../system/filters/Filter.js';
import PermissionService from '../system/permissions/PermissionService.js';
import User from '../system/user/User.js';
import _ from 'lodash';
import MicroserviceSchema from '../system/microservices/MicroserviceSchema.js';
import MicroserviceService from '../system/microservices/MicroserviceService.js';
import FilterService from '../system/filters/FilterService.js';
import { populateSchemaWidgets } from '../system/schemas/SchemaUtils.js';
import SchemaService from '../system/schemas/SchemaService.js';
import type SharedDocumentUser from '../system/sharedDocument/SharedDocumentUser.js';
import type { ServiceInstallDocument } from '../system/microservices/ServiceInstallDocument.js';
import ServiceInstallDocumentService from '../system/microservices/ServiceInstallDocument.js';

const permissionRead = PermissionService.getInstance().createPermission({
    label: 'List microservices',
    type: "allow",
    schema: `Microservice`,
    actions: ['read'],
});

const permissionInstall = PermissionService.getInstance().createPermission({
    label: 'Register/Install a microservice',
    type: "allow",
    schema: `Microservice`,
    actions: ['install'],
});

const permissionTasks = PermissionService.getInstance().createPermission({
    label: 'Run a task of a microservice',
    type: "allow",
    schema: `Microservice`,
    actions: ['task'],
});

/**
 * Service singleton to work with menus
 *
 * @class MicroserviceResolver
 */
class MicroserviceResolver {
    private static instance: MicroserviceResolver;

    /**
     * Creates an instance of MicroserviceResolver.
     * @memberof MicroserviceResolver
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionRead);
        permissionService.register(permissionInstall);
    }

    public static getInstance(): MicroserviceResolver {
        if (!MicroserviceResolver.instance) {
            MicroserviceResolver.instance = new MicroserviceResolver();
        }

        return MicroserviceResolver.instance;
    }

    /**
     * Returns all registered microservices with permission check
     *
     * @param {User} user
     * @return {*}  {Promise<Array<IMicroservice>>}
     * @memberof MicroserviceResolver
     */
    public async getMicroservices(args: {
        user: User;
        filter?: IFilter<IMicroservice>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IMicroservice>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("microservice");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            _hid: "",
            fields: {
                deleted: {$ne: true},
                ...args.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        const microservices = MicroserviceService.getInstance().getMicroservices({ filter, limit, sort, skip });

        return {
            data: permissionReadChecker.applyPermissionOnContents(microservices.data),
            length: microservices.length,
        };
    }

    /**
     * Returns a specific Service by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Service>}
     * @memberof MicroserviceResolver
     */
    public async getServiceById(id: string, user: User): Promise<Partial<IMicroservice>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const service = MicroserviceService.getInstance().getMicroserviceById(id);

        return  service ? permissionReadChecker.applyPermissionOnContent(service) : undefined;
    }

    /**
     * register a new microservice in the system with permission check
     *
     * @param {IMicroservice} microserviceConfiguration
     * @param {User} user
     * @memberof MicroserviceResolver
     */
    public async registerMicroservice(microserviceConfiguration: IMicroservice, user: User) {
        const registeredMicroservice = await MicroserviceService.getInstance().registerMicroservice(microserviceConfiguration);
        return registeredMicroservice.cloneValues();
    }

    /**
     * Join the live document of a service's installation.
     *
     * Gated by the install permission — whoever may start one may watch it, including one started
     * by someone else, which is the point: a second administrator opening the page sees that an
     * installation is already under way instead of triggering a second.
     *
     * Creating the instance before seeding it is deliberate. The reverse order has a gap in which
     * the installation's publish is still a no-op while the read already returned the older state,
     * and a run finishing in that gap would leave the document stale forever.
     */
    public async joinInstallDocument(user: User, serviceHid: string): Promise<{ room: ServiceInstallDocument; userDoc: SharedDocumentUser }> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        const service = ServiceInstallDocumentService.getInstance();
        const room = service.getOrCreate(serviceHid);

        // Seeds an observer joining while a run is going on, and one joining long after it ended —
        // the last run is kept precisely so a failure stays readable.
        const run = service.getRun(serviceHid);
        if (run) {
            room.setInitialDocument(JSON.parse(JSON.stringify(run)));
        }

        const userDoc = await room.join(user);
        return { room, userDoc };
    }


    /**
     * returns all information's of an installation process with permission check
     *
     * @param {string} id
     * @param {User} user
     * @return {*}
     * @memberof MicroserviceResolver
     */
    public async getInstallInfos(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await MicroserviceService.getInstance().getInstallInfo(id);
    }

    /**
     * What a pending update would apply, with permission check.
     *
     * Same gate as installing: whoever may install may update, and both are the moment the operator
     * sees what a service brings before agreeing to it.
     */
    public async getUpdateInfos(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await MicroserviceService.getInstance().getUpdateInfo(id);
    }


    /**
     * Pending updates across all installed services — the list's badge feed. Read-only.
     */
    public async getPendingUpdates(user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        return await MicroserviceService.getInstance().getPendingUpdates();
    }

    /**
     * Whether a newer version is waiting, without arming anything.
     *
     * Deliberately separate from {@link getUpdateInfos}: that one reads the whole package and
     * records the operator's consent to it, which is far too much for a page that only wants to
     * know whether to offer an update at all.
     */
    public async getPendingUpdate(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        const pending = await MicroserviceService.getInstance().getPendingUpdate(id);
        return pending ?? { pending: false };
    }


    /**
     * Fetch the service's image again and report what came with it.
     *
     * Needs the install permission although it changes nothing about the service: it pulls, and
     * pulling is reaching out to a registry with this instance's credentials. Reading whether an
     * update exists afterwards is free — the answer sits in the image on disk.
     *
     * `{ pending: false }` is the answer to "is there anything new?" being no. Worth saying out loud
     * rather than showing an empty dialog that looks like nothing happened.
     */
    public async checkForUpdate(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        const pending = await MicroserviceService.getInstance().checkForUpdate(id);
        return pending ?? { pending: false };
    }


    /**
     * applies a pending update with permission check
     */
    public async updateMicroservice(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await MicroserviceService.getInstance().updateMicroservice(id);
    }


    /**
     * installs a registered microservice with permission check
     *
     * @param {string} id
     * @param {User} user
     * @return {*} 
     * @memberof MicroserviceResolver
     */
    public async installMicroservice(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await MicroserviceService.getInstance().installMicroservice(id);
    }


    /**
     * Add a core-managed service (pull image + run container). Provisioning is an install-tier
     * operation, so it is gated by the install permission.
     *
     * @param input image reference, unique network name, optional pull source
     * @param {User} user
     * @memberof MicroserviceResolver
     */
    public async addManagedService(input: { image: string; name?: string; pullSource?: string }, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await MicroserviceService.getInstance().addManagedService(input);
    }

    /**
     * The polled provisioning view of a managed-service add (ordered steps + logs). The add dialog
     * polls this; gated like provisioning.
     *
     * @param {string} provisioningId
     * @param {User} user
     * @memberof MicroserviceResolver
     */
    public async getProvisioning(provisioningId: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await MicroserviceService.getInstance().getProvisioning(provisioningId);
    }

    /**
     * Remove a provisioning's container (cleanup after a failed/timed-out add).
     *
     * @param {string} provisioningId
     * @param {User} user
     * @memberof MicroserviceResolver
     */
    public async removeProvisioning(provisioningId: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        await MicroserviceService.getInstance().removeProvisioning(provisioningId);
        return { removed: true };
    }

    /**
     * Start a managed service's container — operational control, gated like running a task.
     *
     * @param {string} id
     * @param {User} user
     * @memberof MicroserviceResolver
     */
    public async startService(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionTasks, roles);

        return (await MicroserviceService.getInstance().startService(id)).cloneValues();
    }

    /**
     * Stop a managed service's container.
     *
     * @param {string} id
     * @param {User} user
     * @memberof MicroserviceResolver
     */
    public async stopService(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionTasks, roles);

        return (await MicroserviceService.getInstance().stopService(id)).cloneValues();
    }

    /**
     * Restart a managed service's container.
     *
     * @param {string} id
     * @param {User} user
     * @memberof MicroserviceResolver
     */
    public async restartService(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionTasks, roles);

        return (await MicroserviceService.getInstance().restartService(id)).cloneValues();
    }

    /**
     * Recreate a managed service's container from the image as it is on this host.
     *
     * Install-level, not task-level: unlike a restart this brings whatever the tag holds *now* to
     * execution, which is the same trust decision installing is.
     */
    public async redeployService(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await MicroserviceService.getInstance().redeployService(id);
    }

    /**
     * Re-apply the delivered configuration under the consent on record — drift repair.
     */
    public async reapplyConfiguration(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await MicroserviceService.getInstance().reapplyConfiguration(id);
    }

    /**
     * Uninstall a service — the installation backwards; data and configuration stay.
     *
     * Same gate as installing: granting and revoking a service's access are the same decision.
     */
    public async uninstallService(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        return await MicroserviceService.getInstance().uninstallService(id);
    }

    /**
     * Remove a not-installed service's record from the list.
     */
    public async removeService(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionInstall, roles);

        await MicroserviceService.getInstance().removeService(id);
        return { removed: true };
    }

    /**
     * Live docker state of a managed service's container — a read-level poll for the manage page.
     *
     * @param {string} id
     * @param {User} user
     * @memberof MicroserviceResolver
     */
    public async getContainerState(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        return await MicroserviceService.getInstance().getContainerState(id);
    }

    /**
     * Checks the status of a specific task of a service
     *
     * @param {string} id
     * @param {User} user
     * @return {*}
     * @memberof MicroserviceResolver
     */
    public async getTaskStatus(id: string, taskName: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionTasks, roles);

        return await MicroserviceService.getInstance().getTaskStatus(id, taskName);
    }


    /**
     * On-demand liveness probe of a registered microservice. A read-level
     * operation — it only pings the service's /health and reports back.
     *
     * @param {string} id
     * @param {User} user
     * @memberof MicroserviceResolver
     */
    public async checkHealth(id: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        return await MicroserviceService.getInstance().checkHealth(id);
    }


    /**
     * Checks the status of a specific task of a service
     *
     * @param {string} id
     * @param {User} user
     * @return {*} 
     * @memberof MicroserviceResolver
     */
    public async startTask(id: string, taskName: string, user: User) {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionTasks, roles);

        return await MicroserviceService.getInstance().startTask(id, taskName);
    }
    

    /**
     * Returns the schema of a microservice
     * @param user 
     * @returns 
     */
    public async getMicroserviceSchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const schema = new MicroserviceSchema();
        const filterFormSchema = FilterService.getInstance().getFilterFormSchema(schema).getDefinition();

        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
            filterSchema: await populateSchemaWidgets(filterFormSchema),
        };
    }
}

export default MicroserviceResolver;
