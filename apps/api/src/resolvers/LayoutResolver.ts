import type { ILayout } from "../system/layout/Layout.js";
import LabelService from "../system/labels/LabelService.js";
import type { ILayoutEmbedded } from "../system/layout/embedded/LayoutEmbedded.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import LayoutService from "../system/layout/LayoutService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import FilterService from "../system/filters/FilterService.js";
import Schema from "../system/schemas/Schema.js";
import SchemaService from "../system/schemas/SchemaService.js";
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import { MENU_POPULATE_EXCLUSIONS } from "../system/menu/menuPopulateExclusions.js";
import { fieldsetSettingsSchema, pageAreaSettingsSchema, sidebarRailSettingsSchema, slotSettingsSchema, wrapperSettingsSchema } from "../system/layout/LayoutSchema.js";

/**
 * @file Resolver of layouts and embedded layouts: lists, reads, creates and updates them and
 * serves their schemas, behind the layout permissions; what a user reads, its `_label` included,
 * goes through the user's read mask. A populated menu keeps its workflow arm's target as a bare
 * hid (MENU_POPULATE_EXCLUSIONS). It also serves the per-element settings schemas (fieldset, wrapper,
 * page area, slot) the layout designer's settings forms build from.
 */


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


class LayoutResolver {
    private static instance: LayoutResolver;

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
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(layouts.data), layouts.data, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: layouts.length,
        };
    }

    public async getLayoutById(id: string, user: User): Promise<Partial<ILayout>> {
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const layout = LayoutService.getInstance().getLayoutById(id);
        if (!layout) {
            return undefined;
        }

        return LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(layout), layout, (values) => permissionReadChecker.applyPermissionOnContent(values));
    }

    public async createLayout(layout: ILayout, user: User, source: string = 'system'): Promise<Partial<ILayout>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, layout);

        const schema = SchemaService.getInstance().getSchema("layout");
        const layoutToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(layout) as ILayout,
            type: "layout",
            _hid: undefined,
        });
        const layoutCreated = await LayoutService.getInstance().createLayout(layoutToCreate.values as ILayout, source);


        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(layoutCreated);
    }

    public async updateLayout(id: string, layout: Partial<ILayout>, user: User, source: string = 'system'): Promise<Partial<ILayout>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, layout);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(layout);

        const loadedLayout = await LayoutService.getInstance().getLayoutById(id);
        if (!loadedLayout) {
            // The client tried to update a layout that isn't known here — e.g. a
            // stale/temp hid sent before a freshly-created layout was reconciled.
            // Fail with a clear message instead of crashing on `.values`.
            throw new Error(`Layout "${id}" not found`);
        }
        // One build only, in the service, against the stored layout: a second build over an already
        // complete dataset would resurrect keys the update cleared with `null` (see FormResolver).
        const layoutUpdated = await LayoutService.getInstance().updateLayout(id, toUpdateWithPermission as ILayout, source);


        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(layoutUpdated);
    }

    public async getLayoutEmbedded(args: {
        user: User;
        filter?: IFilter;
        limit?: number;
        skip?: number;
        sort?: IListSort;
    }): Promise<IListResponse<Partial<ILayoutEmbedded>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("layoutEmbedded");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            ...args.filter ? args.filter : {},
            ...permissionFilterAddition,
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        const embedded = LayoutService.getInstance().getLayoutEmbedded({ skip, limit, sort, filter });

        const populatedItems: Array<ILayoutEmbedded> = [];
        for (const item of embedded.data) {
            const populated = await populateByLevel({ maxLevel: 1, data: item , exclude: [["bundle"]], excludeByType: MENU_POPULATE_EXCLUSIONS }) as ILayoutEmbedded;
            populatedItems.push(populated);
        }

        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(populatedItems), embedded.data, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: populatedItems.length,
        };
    }

    public async getLayoutEmbeddedById(id: string, user: User): Promise<Partial<ILayoutEmbedded>> {
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const embedded = LayoutService.getInstance().getLayoutEmbeddedById(id);
        if (!embedded) {
            return undefined;
        }

        const output = await populateByLevel({ maxLevel: 1, data: embedded , exclude: [["parent"], ["bundle"]], excludeByType: MENU_POPULATE_EXCLUSIONS }) as ILayoutEmbedded;
        return LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(output), embedded, (values) => permissionReadChecker.applyPermissionOnContent(values));
    }

    public async getLayoutSchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const layouts = LayoutService.getInstance().getLayouts();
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

    /**
     * Per-element-type settings schemas for the layout designer. Each is a
     * standalone field schema (widgets populated) so the designer's settings
     * <Form> builds itself from the backend definition instead of hand-coded
     * controls: the merged `fieldset` element and the `wrapper` (props minus
     * region), the `pageArea` (props minus region and the palette-fixed area),
     * the structural `slot`'s presentation keys, and the layout's `sidebarRail`
     * (enabled, sections).
     */
    public async getElementSchemas(): Promise<{ fieldset: ISchema; wrapper: ISchema; pageArea: ISchema; slot: ISchema; sidebarRail: ISchema }> {
        return {
            fieldset: await populateSchemaWidgets(fieldsetSettingsSchema()),
            wrapper: await populateSchemaWidgets(wrapperSettingsSchema()),
            pageArea: await populateSchemaWidgets(pageAreaSettingsSchema()),
            slot: await populateSchemaWidgets(slotSettingsSchema()),
            sidebarRail: await populateSchemaWidgets(sidebarRailSettingsSchema()),
        };
    }
}

export default LayoutResolver;
