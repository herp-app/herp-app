import type { IBundle } from "../system/bundles/Bundle.js";
import LabelService from "../system/labels/LabelService.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { IFilter } from "../system/filters/Filter.js";
import BundleService, { withoutRequires } from "../system/bundles/BundleService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import BundleSchema from "../system/bundles/BundleSchema.js";
import SocketService from "../api/websocket/SocketService.js";
import FilterService from "../system/filters/FilterService.js";
import { withoutFiltersOn } from "../system/filters/FilterFormSchema.js";
import { populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import SchemaService from "../system/schemas/SchemaService.js";
import ConfigTypeRegistry from "../system/configTypes/ConfigTypeRegistry.js";

/**
 * @file Bundle resolver: listing, reading, creating, updating and deleting bundles, gated on the
 * Bundle permissions, and their schema with its filter schema. What a user reads, its `_label`
 * included, goes through the user's read mask. An update hands a description the designer cleared
 * on to BundleService as null, so the yml loses it. `requires` of a bundle is maintained by hand in
 * the yml: the served schema has no such field, so no form shows an input for it, and its filter
 * schema offers no filter on it. A save ignores the key altogether: a create and an update take it
 * out of the body before they build, so a sent list changes nothing and a broken one is not refused.
 */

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
        q?: string;
    }): Promise<IListResponse<Partial<IBundle>>> {
        const { user, limit, skip, sort, q } = args;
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

        const bundles = BundleService.getInstance().getBundles({skip, limit, sort, filter, q});

        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(bundles.data), bundles.data, (values) => permissionReadChecker.applyPermissionOnContent(values)),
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
            return LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(bundle), bundle, (values) => permissionReadChecker.applyPermissionOnContent(values));
        }

        return {};
    }


    /**
     * Creates a Bundle with user context
     *
     * @param {IBundle} sent the body of the request
     * @param {User} user
     * @return {*}  {Promise<Bundle>}
     * @memberof BundleResolver
     */
    public async createBundle(sent: IBundle, user: User): Promise<Partial<IBundle>> {
        const roles = await user.getRoles();
        // A save ignores `requires`: the key leaves the body before anything is checked or built.
        const bundle = withoutRequires(sent);

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, bundle);

        // get schema with permissions
        const schema = SchemaService.getInstance().getSchema("bundle");
        const bundleToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(bundle) as IBundle,
            type: "bundle",
            _hid: undefined,
        });
        const bundleToReturn = await BundleService.getInstance().createBundle(bundleToCreate.values as IBundle);


        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(bundleToReturn);
    }

    /**
     * Update a Bundle with user context
     *
     * @param {IBundle} sent the body of the request
     * @param {User} user
     * @return {*}  {Promise<Bundle>}
     * @memberof BundleResolver
     */
    public async updateBundle(id: string, sent: Partial<IBundle>, user: User): Promise<Partial<IBundle>> {
        const roles = await user.getRoles();
        // A save ignores `requires`: the key leaves the body before anything is checked or built.
        const bundle = withoutRequires(sent);

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, bundle);
        const loadedBundle = await BundleService.getInstance().getBundleById(id);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(bundle);

        const schemaUpdate = SchemaService.getInstance().getSchema("bundle");
        
        //  makes a complete dataset out of partial data considering the permissions (strips forbidden fields)
        const bundleUpdateData = schemaUpdate.build(toUpdateWithPermission as IBundle, loadedBundle.values);
        // The build drops a description the designer cleared, and the service's build would take the
        // stored one back: it travels on as null, so the yml loses it.
        const cleared = ConfigTypeRegistry.getInstance().clearedValues("bundle", toUpdateWithPermission);

        // perform the update and getting the complete data without handling permission back
        const bundleToReturn = await BundleService.getInstance().updateBundle(id, { ...bundleUpdateData.values, ...cleared } as IBundle);
        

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

    }


    public async getBundleSchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const schema = new BundleSchema();
        // The list gets no filter: not on the list itself and not on a key of its entries.
        const filterFormSchema = withoutFiltersOn(FilterService.getInstance().getFilterFormSchema(schema).getDefinition(), "requires");
        // `requires` is maintained by hand in the yml, so the form gets no input for it.
        const definition = schema.getDefinition();
        delete definition.requires;

        return {
            schema: await populateSchemaWidgets(definition),
            filterSchema: await populateSchemaWidgets(filterFormSchema),
        };
    }


}

export default BundleResolver;
