import type { IBundle } from "../system/bundles/Bundle.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { IFilter } from "../system/filters/Filter.js";
import BundleService from "../system/bundles/BundleService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import BundleSchema from "../system/bundles/BundleSchema.js";
import SocketService from "../api/websocket/SocketService.js";
import FilterService from "../system/filters/FilterService.js";
import Schema from "../system/schemas/Schema.js";
import FieldService from "../system/fields/FieldService.js";
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import SchemaService from "../system/schemas/SchemaService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";



const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a Bundle",
    type: "allow",
    schema: "Bundle",
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Bundle",
    type: "allow",
    schema: "Bundle",
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Bundle",
    type: "allow",
    schema: "Bundle",
    actions: ["create"],
});

const permissionDelete = PermissionService.getInstance().createPermission({
    label: "Delete a Bundle",
    type: "allow",
    schema: "Bundle",
    actions: ["delete"],
});


/**
 * Service singleton to work with bundles
 *
 * @class BundleService
 */
class BundleResolver {
    private static instance: BundleResolver;
    
    /**
     * Creates an instance of BundleService.
     * @memberof BundleService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionDelete);
        permissionService.register(permissionRead);
    }

    public static getInstance(): BundleResolver {
        if (!BundleResolver.instance) {
            BundleResolver.instance = new BundleResolver();
        }

        return BundleResolver.instance;
    }


    /**
     * Returns all Bundles for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Bundle>>}
     * @memberof BundleResolver
     */
    public async getBundles(args: {
        user: User;
        filter?: IFilter, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IBundle>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);
        
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();

        const filterMask: IFilter = {
            fields: {
                deleted: {$ne: true},
                ...args.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        const bundleFilterSchema = FilterService.getInstance().getFilterSchema(new BundleSchema());
        const filter = bundleFilterSchema.build(filterMask);

        const bundles = BundleService.getInstance().getBundles({skip, limit, sort, filter});

        return {
            data: permissionReadChecker.applyPermissionOnContents(bundles.data),
            length: bundles.length,
        };
    }


    /**
     * Returns a specific Bundle by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Bundle>}
     * @memberof BundleResolver
     */
    public async getBundleById(id: string, user: User): Promise<Partial<IBundle>> {
        const roles = await user.getRoles();

        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const bundle = BundleService.getInstance().getBundleById(id);
        if (bundle) {
            return permissionReadChecker.applyPermissionOnContent(bundle);
        }

        return {};
    }


    /**
     * Creates a Bundle with user context
     *
     * @param {IBundle} bundle
     * @param {User} user
     * @return {*}  {Promise<Bundle>}
     * @memberof BundleResolver
     */
    public async createBundle(bundle: IBundle, user: User): Promise<Partial<IBundle>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, bundle);

        // get schema with permissions
        const schema = SchemaService.getInstance().getSchema("bundle");
        const bundleToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(bundle) as IBundle,
            type: "bundle",
            _hid: undefined,
        });
        const bundleToReturn = await BundleService.getInstance().createBundle(bundleToCreate.values as IBundle);

        // Trigger events
        EventLogService.getInstance().emit({
            source: ["bundle", bundleToReturn.name], 
            action: "create", 
            name: "bundle:create", 
            payload: {data: bundleToReturn._hid.toString()},
        });

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(bundleToReturn);
    }

    /**
     * Update a Bundle with user context
     *
     * @param {IBundle} bundle
     * @param {User} user
     * @return {*}  {Promise<Bundle>}
     * @memberof BundleResolver
     */
    public async updateBundle(id: string, bundle: Partial<IBundle>, user: User): Promise<Partial<IBundle>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, bundle);
        const loadedBundle = await BundleService.getInstance().getBundleById(id);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(bundle);

        const schemaUpdate = SchemaService.getInstance().getSchema("bundle");
        
        //  makes a complete dataset out of partial data considering the permissions (strips forbidden fields)
        const bundleUpdateData = schemaUpdate.build(toUpdateWithPermission as IBundle, loadedBundle.values);

        // perform the update and getting the complete data without handling permission back
        const bundleToReturn = await BundleService.getInstance().updateBundle(id, bundleUpdateData.values);
        
        // Trigger events
        EventLogService.getInstance().emit({
            source: ["bundle", bundleToReturn.name], 
            action: "update", 
            name: "bundle:update", 
            payload: {data: bundleToReturn._hid.toString()},
        });

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(bundleToReturn.values);
    }


    /**
     * Delete a Bundle with user context
     *
     * @param {string} id
     * @param {User} user
     * @memberof BundleResolver
     */
    public async deleteBundle(id: string, user: User): Promise<void> {
        const roles = await user.getRoles();

        PermissionService.getInstance().checkPermissionStrict(permissionDelete, roles, {});

        await BundleService.getInstance().deleteBundle(id);

        // Trigger events
        EventLogService.getInstance().emit({
            source: ["bundle", id],
            action: "delete",
            name: "bundle:delete",
            payload: { data: id },
        });
    }


    public async getBundleSchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const schema = new BundleSchema();

        // Populate form filter to fill with widget data
        const filterFormSchema = FilterService.getInstance().getFilterFormSchema(schema).getDefinition();
        const filterSchemaSchema = new Schema("FilterSchemaSchema").setField("structure", FieldService.getInstance().getFieldById("Field__keyValue.603fa96c6b1f762929c58e62"));
        const filterBC = filterSchemaSchema.build({structure: filterFormSchema});

        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
            filterSchema: (await populateByLevel({data: filterBC, exclude: [["bundle"]]})).structure as ISchema,
        };
    }


}

export default BundleResolver;
