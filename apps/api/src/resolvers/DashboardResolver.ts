import type { IDashboard } from "../system/dashboards/Dashboard.js";
import LabelService from "../system/labels/LabelService.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import Dashboard from "../system/dashboards/Dashboard.js";
import DashboardService from "../system/dashboards/DashboardService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import { MENU_POPULATE_EXCLUSIONS } from "../system/menu/menuPopulateExclusions.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import SchemaService from "../system/schemas/SchemaService.js";
import FilterService from "../system/filters/FilterService.js";
import Resolver from "../system/resolver/Resolver.js";
import DashboardSchema from "../system/dashboards/DashboardSchema.js";

/**
 * @file Resolver of dashboard configurations: lists, reads, creates and updates dashboards and
 * serves their schema, behind the dashboard permissions; what a user reads, its `_label` included,
 * goes through the user's read mask. A populated menu keeps its workflow arm's target as a bare
 * hid (MENU_POPULATE_EXCLUSIONS).
 */


const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a Dashboard",
    type: "allow",
    schema: `Dashboard`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Dashboard",
    type: "allow",
    schema: `Dashboard`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Dashboard",
    type: "allow",
    schema: `Dashboard`,
    actions: ["create"],
});


/**
 * Resolver singleton for the Dashboard resource. Mirrors `DisplayResolver`
 * minus the entity populate path — dashboards aren't entity-bound.
 */
class DashboardResolver {
    private static instance: DashboardResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): DashboardResolver {
        if (!DashboardResolver.instance) {
            DashboardResolver.instance = new DashboardResolver();
        }

        return DashboardResolver.instance;
    }


    private async _populate (props: {data: Dashboard}): Promise<IDashboard> {
        const {data} = props;

        // Same shallow populate as DisplayResolver — depth-3 to cover layout
        // references one level into slots without dragging widget docs in.
        let output: IDashboard = await populateByLevel({data, maxLevel: 3, exclude: [["bundle"]], excludeByType: MENU_POPULATE_EXCLUSIONS}) as IDashboard;

        // Populate Layouts. New dashboards may have no layouts yet — guard.
        if (Array.isArray(data.layouts)) {
            for (const [index, layout] of data.layouts.entries()) {
                const link = await Resolver.resolve("Layout", layout.layout as string);
                output.layouts[index].layout = link.cloneValues();
            }
        }

        return output;
    }


    public async getDashboards(args: {
        user: User;
        filter?: IFilter<IDashboard>;
        limit?: number;
        skip?: number;
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IDashboard>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("dashboard");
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

        const dashboards = DashboardService.getInstance().getDashboards({skip, limit, sort, filter});

        const populatedDashboards: Array<IDashboard> = [];
        for (const item of dashboards.data) {
            populatedDashboards.push(await this._populate({data: item}));
        }

        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(populatedDashboards), dashboards.data, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: dashboards.length,
        };
    }


    public async getDashboardById(id: string, user: User): Promise<Partial<IDashboard>> {
        const roles = await user.getRoles();

        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const dashboard = DashboardService.getInstance().getDashboardById(id);
        let output: IDashboard;

        if (dashboard) {
            output = await this._populate({data: dashboard});
        }

        return output ? LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(output), dashboard, (values) => permissionReadChecker.applyPermissionOnContent(values)) : undefined;
    }


    public async createDashboard(dashboard: IDashboard, user: User, source: string = 'system'): Promise<Partial<IDashboard>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, dashboard);

        const schema = SchemaService.getInstance().getSchema("dashboard");
        const dashboardToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(dashboard) as IDashboard,
            type: "dashboard",
            _hid: undefined,
        });
        const dashboardCreated = await DashboardService.getInstance().createDashboard(dashboardToCreate.values as IDashboard, source);
        const populated = await this._populate({data: dashboardCreated});
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populated);
    }


    public async updateDashboard(id: string, dashboard: Partial<IDashboard>, user: User, source: string = 'system'): Promise<Partial<IDashboard>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, dashboard);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(dashboard);

        // One build only, in the service, against the stored dashboard: a second build over an
        // already complete dataset would resurrect keys the update cleared with `null` (see FormResolver).
        const dashboardUpdated = await DashboardService.getInstance().updateDashboard(id, toUpdateWithPermission as IDashboard, source);

        const populated = await this._populate({data: dashboardUpdated});
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populated);
    }


    /**
     * Returns the Dashboard schema (with widgets populated) so the create form can render its fields.
     */
    public async getDashboardSchema(_user: User): Promise<{schema: ISchema}> {
        const schema = new DashboardSchema();
        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
        };
    }
}

export default DashboardResolver;
