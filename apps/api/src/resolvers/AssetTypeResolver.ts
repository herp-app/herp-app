import type { IAssetType } from "../system/assetTypes/AssetType.js";
import _ from "lodash";
import LabelService from "../system/labels/LabelService.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import AssetTypeSchema from "../system/assetTypes/AssetTypeSchema.js";
import AssetTypeService from "../system/assetTypes/AssetTypeService.js";
import FilterService from "../system/filters/FilterService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import SchemaService from "../system/schemas/SchemaService.js";
import User from "../system/user/User.js";
import { populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import ConfigTypeRegistry from "../system/configTypes/ConfigTypeRegistry.js";

/**
 * @file Asset type resolver: listing, reading, creating, updating and removing asset type
 * definitions, gated on the AssetType permissions, and their schema for the create form. What a
 * user reads, its `_label` included, goes through the user's read mask. An update hands a
 * description the designer cleared on to AssetTypeService as null, so the yml loses it.
 */

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read an AssetType",
    type: "allow",
    schema: `AssetType`,
    actions: ["read"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create an AssetType",
    type: "allow",
    schema: `AssetType`,
    actions: ["create"],
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update an AssetType",
    type: "allow",
    schema: `AssetType`,
    actions: ["update"],
});

const permissionDelete = PermissionService.getInstance().createPermission({
    label: "Delete an AssetType",
    type: "allow",
    schema: `AssetType`,
    actions: ["delete"],
});


/**
 * Resolver singleton for the AssetType definition resource. Mirrors
 * `DashboardResolver` (config CRUD via the corresponding App, which
 * persists through MigrationService). AssetType administration is
 * deliberately NOT part of the install-time user role — file *type*
 * definitions are admin territory; working with Assets is not.
 */
class AssetTypeResolver {
    private static instance: AssetTypeResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
        permissionService.register(permissionDelete);
    }

    public static getInstance(): AssetTypeResolver {
        if (!AssetTypeResolver.instance) {
            AssetTypeResolver.instance = new AssetTypeResolver();
        }

        return AssetTypeResolver.instance;
    }


    public async getAssetTypes(args: {
        user: User;
        filter?: IFilter<IAssetType>;
        limit?: number;
        skip?: number;
        sort?: IListSort;
        q?: string;
    }): Promise<IListResponse<Partial<IAssetType>>> {
        const { user, limit, skip, sort, q } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("assetType");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            _hid: "",
            fields: {
                deleted: { $ne: true },
                ...args.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            },
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        const assetTypes = AssetTypeService.getInstance().getAssetTypes({ skip, limit, sort, filter, q });
        const raw = assetTypes.data.map((assetType) => assetType.cloneValues());

        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(raw), assetTypes.data, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: assetTypes.length,
        };
    }


    public async getAssetTypeById(id: string, user: User): Promise<Partial<IAssetType> | undefined> {
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const assetType = AssetTypeService.getInstance().getAssetTypeById(id);
        return assetType ? LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(assetType.cloneValues()), assetType, (values) => permissionReadChecker.applyPermissionOnContent(values)) : undefined;
    }


    public async createAssetType(assetType: IAssetType, user: User, source: string = 'system'): Promise<Partial<IAssetType>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, assetType);

        const schema = SchemaService.getInstance().getSchema("assetType");
        const assetTypeToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(assetType) as IAssetType,
            type: "assetType",
            _hid: undefined,
        });
        const created = await AssetTypeService.getInstance().createAssetType(assetTypeToCreate.values as IAssetType, source);
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(created.cloneValues());
    }


    public async updateAssetType(id: string, assetType: Partial<IAssetType>, user: User, source: string = 'system'): Promise<Partial<IAssetType>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, assetType);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(assetType);

        const loaded = AssetTypeService.getInstance().getAssetTypeById(id);
        if (!loaded) {
            throw new Error(`The AssetType with the id ${id} does not exist.`);
        }
        const schemaUpdate = SchemaService.getInstance().getSchema("assetType");
        const updateData = schemaUpdate.build(toUpdateWithPermission as IAssetType, loaded.values);
        // The build drops a description the designer cleared, and the service's build would take the
        // stored one back: it travels on as null, so the yml loses it. Only the description's: any other
        // key cleared to null keeps its yml key, as before.
        const cleared = _.pick(ConfigTypeRegistry.getInstance().clearedValues("assetType", toUpdateWithPermission), "description");

        const updated = await AssetTypeService.getInstance().updateAssetType(id, { ...updateData.values, ...cleared } as IAssetType, source);
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(updated.cloneValues());
    }


    public async removeAssetType(id: string, user: User, source: string = 'system'): Promise<void> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionDelete, roles, {});
        await AssetTypeService.getInstance().removeAssetType(id, source);
    }


    /**
     * Returns the AssetType schema (with widgets populated) so the create
     * form can render its fields.
     */
    public async getAssetTypeSchema(_user: User): Promise<{ schema: ISchema }> {
        const schema = new AssetTypeSchema();
        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
        };
    }
}

export default AssetTypeResolver;
