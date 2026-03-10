import type { ILayout } from "../system/layout/Layout.js";
import type { ILayoutEmbedded } from "../system/layout/embedded/LayoutEmbedded.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import LayoutService from "../system/layout/LayoutService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import FilterService from "../system/filters/FilterService.js";
import Schema from "../system/schemas/Schema.js";
import SchemaService from "../system/schemas/SchemaService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";


const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a Layout",
    type: "allow",
    schema: `Layout`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Layout",
    type: "allow",
    schema: `Layout`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Layout",
    type: "allow",
    schema: `Layout`,
    actions: ["create"],
});


/**
 * Service singleton to work with layouts
 *
 * @class LayoutService
 */
class LayoutResolver {
    private static instance: LayoutResolver;
    
    /**
     * Creates an instance of LayoutService.
     * @memberof LayoutService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): LayoutResolver {
        if (!LayoutResolver.instance) {
            LayoutResolver.instance = new LayoutResolver();
        }

        return LayoutResolver.instance;
    }

    /**
     * Returns all Layouts for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Layout>>}
     * @memberof LayoutResolver
     */
    public async getLayouts(args: {
        user: User;
        filter?: IFilter<ILayout>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<ILayout>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("layout");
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

        const layouts = LayoutService.getInstance().getLayouts({skip, limit, sort, filter});
        
        return {
            data: permissionReadChecker.applyPermissionOnContents(layouts.data),
            length: layouts.length,
        };
    }


    /**
     * Returns a specific Layout by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Layout>}
     * @memberof LayoutResolver
     */
    public async getLayoutById(id: string, user: User): Promise<Partial<ILayout>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const layout = LayoutService.getInstance().getLayoutById(id);
        if (!layout) {
            return undefined;
        }

        return permissionReadChecker.applyPermissionOnContent(layout);
    }


    /**
     * Creates a Layout with user context
     *
     * @param {ILayout} layout
     * @param {User} user
     * @return {*}  {Promise<Layout>}
     * @memberof LayoutResolver
     */
    public async createLayout(layout: ILayout, user: User): Promise<Partial<ILayout>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, layout);

        // get schema with permissions
        const schema = SchemaService.getInstance().getSchema("layout");
        const layoutToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(layout) as ILayout,
            type: "layout",
            _hid: undefined,
        });
        const layoutCreated = await LayoutService.getInstance().createLayout(layoutToCreate.values as ILayout);

        EventLogService.getInstance().emit({
            source: ["layout", layoutCreated.name],
            action: "create",
            name: "layout:create",
            payload: {data: layoutCreated._hid.toString()},
        });

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(layoutCreated);
    }

    /**
     * Update a Layout with user context
     *
     * @param {ILayout} layout
     * @param {User} user
     * @return {*}  {Promise<Layout>}
     * @memberof LayoutResolver
     */
    public async updateLayout(id: string, layout: Partial<ILayout>, user: User): Promise<Partial<ILayout>> {
    const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, layout);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(layout);

        const loadedLayout = await LayoutService.getInstance().getLayoutById(id);
        const schemaUpdate = SchemaService.getInstance().getSchema("layout");
        
        //  makes a complete dataset out of partial data considering the permissions (strips forbidden fields)
        const layoutUpdateData = schemaUpdate.build(toUpdateWithPermission as ILayout, loadedLayout.values);

        const layoutUpdated = await LayoutService.getInstance().updateLayout(id, layoutUpdateData.values);

        EventLogService.getInstance().emit({
            source: ["layout", layoutUpdated.name],
            action: "update",
            name: "layout:update",
            payload: {data: id},
        });

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(layoutUpdated);
    }



    /**
     * Returns all LayoutEmbedded for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Layout>>}
     * @memberof LayoutResolver
     */
    public async getLayoutEmbedded(args: {
        user: User;
        filter?: IFilter<ILayoutEmbedded>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<ILayoutEmbedded>>> {
        const { user, limit, skip, sort } = args;
        // Thats why each schema is different for every data and would be destroyed by caching.
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("layoutEmbedded");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            ...args.filter ? args.filter : {},
            ...permissionFilterAddition,
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        const embedded = LayoutService.getInstance().getLayoutEmbedded({skip, limit, sort, filter});

        const layoutsWithPermission: Array<ILayoutEmbedded> = [];
        for (const item of embedded.data) {
            const populated = await populateByLevel({maxLevel: 1, data: item, exclude: [["bundle"]] }) as ILayoutEmbedded;
            layoutsWithPermission.push(populated);
        }
        
        return {
            data: permissionReadChecker.applyPermissionOnContents(layoutsWithPermission),
            length: layoutsWithPermission.length,
        };
    }


    /**
     * Returns a specific Layout by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Layout>}
     * @memberof LayoutResolver
     */
    public async getLayoutEmbeddedById(id: string, user: User): Promise<Partial<ILayoutEmbedded>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const layout = LayoutService.getInstance().getLayoutEmbeddedById(id);
        if (!layout) {
            return undefined;
        }

        const output = await populateByLevel({maxLevel: 1, data: layout, exclude: [["parent"], ["bundle"]]}) as ILayoutEmbedded;
        return permissionReadChecker.applyPermissionOnContent(output);
        
    }

    public async getLayoutSchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const oneColumnLayout = LayoutService.getInstance().getLayoutById("Layout.60866b7a6a08f4edbfecbce8");
        const schema = oneColumnLayout.schema;

        // Populate form filter to fill with widget data
        const filterFormSchema = FilterService.getInstance().getFilterFormSchema(schema).getDefinition();
        const filterSchemaSchema = new Schema("FilterSchemaSchema");
        const filterBC = filterSchemaSchema.build({structure: filterFormSchema});

        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
            filterSchema: (await populateByLevel({data: filterBC, exclude: [["bundle"]]})).structure as ISchema,
        };
    }
}

export default LayoutResolver;
