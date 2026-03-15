import type { ILayout2 } from "../system/layout2/Layout2.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import Layout2Service from "../system/layout2/Layout2Service.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import FilterService from "../system/filters/FilterService.js";
import Schema from "../system/schemas/Schema.js";
import SchemaService from "../system/schemas/SchemaService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";


const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a Layout2",
    type: "allow",
    schema: `Layout2`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Layout2",
    type: "allow",
    schema: `Layout2`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Layout2",
    type: "allow",
    schema: `Layout2`,
    actions: ["create"],
});


class Layout2Resolver {
    private static instance: Layout2Resolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): Layout2Resolver {
        if (!Layout2Resolver.instance) {
            Layout2Resolver.instance = new Layout2Resolver();
        }

        return Layout2Resolver.instance;
    }

    public async getLayouts(args: {
        user: User;
        filter?: IFilter<ILayout2>,
        limit?: number;
        skip?: number;
        sort?: IListSort;
    }): Promise<IListResponse<Partial<ILayout2>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("layout2");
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

        const layouts = Layout2Service.getInstance().getLayouts({skip, limit, sort, filter});

        return {
            data: permissionReadChecker.applyPermissionOnContents(layouts.data),
            length: layouts.length,
        };
    }

    public async getLayoutById(id: string, user: User): Promise<Partial<ILayout2>> {
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const layout = Layout2Service.getInstance().getLayoutById(id);
        if (!layout) {
            return undefined;
        }

        return permissionReadChecker.applyPermissionOnContent(layout);
    }

    public async createLayout(layout: ILayout2, user: User): Promise<Partial<ILayout2>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, layout);

        const schema = SchemaService.getInstance().getSchema("layout2");
        const layoutToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(layout) as ILayout2,
            type: "layout2",
            _hid: undefined,
        });
        const layoutCreated = await Layout2Service.getInstance().createLayout(layoutToCreate.values as ILayout2);

        EventLogService.getInstance().emit({
            source: ["layout2", layoutCreated.name],
            action: "create",
            name: "layout2:create",
            payload: {data: layoutCreated._hid.toString()},
        });

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(layoutCreated);
    }

    public async updateLayout(id: string, layout: Partial<ILayout2>, user: User): Promise<Partial<ILayout2>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, layout);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(layout);

        const loadedLayout = await Layout2Service.getInstance().getLayoutById(id);
        const schemaUpdate = SchemaService.getInstance().getSchema("layout2");

        const layoutUpdateData = schemaUpdate.build(toUpdateWithPermission as ILayout2, loadedLayout.values);
        const layoutUpdated = await Layout2Service.getInstance().updateLayout(id, layoutUpdateData.values);

        EventLogService.getInstance().emit({
            source: ["layout2", layoutUpdated.name],
            action: "update",
            name: "layout2:update",
            payload: {data: id},
        });

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(layoutUpdated);
    }

    public async getLayoutSchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const layouts = Layout2Service.getInstance().getLayouts();
        if (!layouts.data.length) {
            return { schema: {}, filterSchema: {} };
        }
        const schema = layouts.data[0].schema;

        const filterFormSchema = FilterService.getInstance().getFilterFormSchema(schema).getDefinition();
        const filterSchemaSchema = new Schema("FilterSchemaSchema");
        const filterBC = filterSchemaSchema.build({structure: filterFormSchema});

        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
            filterSchema: (await populateByLevel({data: filterBC, exclude: [["bundle"]]})).structure as ISchema,
        };
    }
}

export default Layout2Resolver;
