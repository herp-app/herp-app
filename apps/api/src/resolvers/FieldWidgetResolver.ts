import type { IFieldWidget } from "../system/fieldWidgets/FieldWidget.js";
import LabelService from "../system/labels/LabelService.js";
import type { IListFilter, IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { IFieldWidgetType } from "../system/fieldWidgets/FieldWidgetType.js";
import type { IFilter } from "../system/filters/Filter.js";
import FieldWidgetService from "../system/fieldWidgets/FieldWidgetService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import SchemaService from "../system/schemas/SchemaService.js";
import FieldWidgetTypeService from "../system/fieldWidgets/FieldWidgetTypeService.js";
import FilterService from "../system/filters/FilterService.js";
import ValidationError from "../system/schemas/ValidationError.js";
import AppService from "../system/apps/AppService.js";
import { appSafeName } from "herp-types/utils";
import type { IFieldWidgetTypeRecord, IFieldWidgetTypeResolvedSource } from "herp-types";
import type FieldWidgetType from "../system/fieldWidgets/FieldWidgetType.js";
import ConfigTypeRegistry from "../system/configTypes/ConfigTypeRegistry.js";

/**
 * @file Resolver of field widgets and their types: lists, reads, creates, updates and deletes
 * widgets behind the FieldWidget permissions (a system-only widget type is refused outside system
 * code), and serves the widget types with their effective configuration schema and, for app-provided
 * ones, their source. What a user reads, its `_label` included, goes through the user's read mask.
 * An update hands a description the designer cleared on to FieldWidgetService as null, so the yml
 * loses it.
 */

/**
 * A widget type as the web receives it: populated, and for app-provided types with the `source`
 * resolved to the url the web loads and whether the app can serve it right now. The App record
 * itself is never populated in — it carries host, port and installation state that a widget
 * chooser has no business seeing.
 */
async function serveWidgetType(widgetType: FieldWidgetType): Promise<Partial<IFieldWidgetTypeRecord>> {
    const populated = await populateByLevel({ data: widgetType, exclude: [["bundle"], ["source", "app"]] }) as Partial<IFieldWidgetType>;
    // The designer authors an instance against the effective schema: an app-provided type's own
    // options plus the shared ones (frame, labels) the api merges in at read time.
    const effectiveSchema = widgetType.effectiveConfigurationSchema;
    if (effectiveSchema) {
        populated.configurationSchema = await populateSchemaWidgets(effectiveSchema);
    }
    // The api-internal schema type and herp-types' ISchema describe the same wire shape.
    const served = populated as unknown as Partial<IFieldWidgetTypeRecord>;
    if (widgetType.source) {
        const app = AppService.getInstance().getAppById(String(widgetType.source.app));
        const resolved: IFieldWidgetTypeResolvedSource = {
            ...widgetType.source,
            // The installed version in the url: a new app version is a new url, so a browser
            // never keeps serving the previous bundle from its cache after an app update.
            url: app ? `/apps/${appSafeName(app.name)}/ui/${widgetType.source.entry}?v=${encodeURIComponent(AppService.getInstance().installedVersionOf(app))}` : "",
            available: app?.installed === true,
        };
        served.source = resolved;
    }
    return served;
}

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a FieldWidget",
    type: "allow",
    schema: `FieldWidget`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a FieldWidget",
    type: "allow",
    schema: `FieldWidget`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a FieldWidget",
    type: "allow",
    schema: `FieldWidget`,
    actions: ["create"],
});

const permissionDelete = PermissionService.getInstance().createPermission({
    label: "Delete a FieldWidget",
    type: "allow",
    schema: `FieldWidget`,
    actions: ["delete"],
});


/**
 * Service singleton to work with fieldWidgets
 *
 * @class FieldWidgetService
 */
class FieldWidgetResolver {
    private static instance: FieldWidgetResolver;
    
    /**
     * Creates an instance of FieldWidgetService.
     * @memberof FieldWidgetService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
        permissionService.register(permissionDelete);
    }

    public static getInstance(): FieldWidgetResolver {
        if (!FieldWidgetResolver.instance) {
            FieldWidgetResolver.instance = new FieldWidgetResolver();
        }

        return FieldWidgetResolver.instance;
    }


    /**
     * Returns all FieldWidgets for api endpoints
     *
     * @param {User} user
     * @return {*}  {Promise<Array<FieldWidget>>}
     * @memberof FieldWidgetResolver
     */
    public async getFieldWidgets(args: {
        user: User;
        filter?: IFilter<IFieldWidget>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IFieldWidget>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("fieldWidget");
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

        const fieldWidgets = FieldWidgetService.getInstance().getFieldWidgets({filter, limit, skip, sort});

        const fieldWidgetsList = await Promise.all(fieldWidgets.data.map(async fieldWidget => {
            const populatedFieldWidget = await populateByLevel({data: fieldWidget, maxLevel: 1, exclude: [["bundle"]]});
            
        
            return populatedFieldWidget as IFieldWidget;
        }));

        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(fieldWidgetsList), fieldWidgets.data, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: fieldWidgets.length,
        };
    }

    /**
     * Returns a specific FieldWidget by id for api endpoints
     *
     * @param {User} user
     * @return {*}  {Promise<FieldWidget>}
     * @memberof FieldWidgetResolver
     */
    public async getFieldWidgetById(id: string, user: User): Promise<Partial<IFieldWidget>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const fieldWidget = FieldWidgetService.getInstance().getFieldWidgetById(id);
        let populatedFieldWidget = await populateByLevel({data: fieldWidget, maxLevel: 1, exclude: [["bundle"]]});
        return LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(populatedFieldWidget), fieldWidget, (values) => permissionReadChecker.applyPermissionOnContent(values));
    }


    /**
     * Creates a FieldWidget with user context
     *
     * @param {IFieldWidget} fieldWidget
     * @param {User} user
     * @return {*}  {Promise<FieldWidget>}
     * @memberof FieldWidgetResolver
     */
    public async createFieldWidget(fieldWidget: IFieldWidget, user: User, source: string = 'system'): Promise<Partial<IFieldWidget>> {
        const roles = await user.getRoles();

        this._assertNotSystemOnly(fieldWidget.widgetType, source);
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, fieldWidget);

        const schema = SchemaService.getInstance().getSchema("fieldWidget");
        const fieldWidgetToCreate = schema.build(permissionChecker.applyPermissionOnContent(fieldWidget) as IFieldWidget);
        const fieldWidgetToReturn = await FieldWidgetService.getInstance().createFieldWidget(fieldWidgetToCreate.values as IFieldWidget, source);
        const populatedFieldWidget = await populateByLevel({data: fieldWidgetToReturn, maxLevel: 1, exclude: [["bundle"]]});
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populatedFieldWidget); 
    }

    /**
     * Update a FieldWidget with user context
     *
     * @param {IFieldWidget} fieldWidget
     * @param {User} user
     * @return {*}  {Promise<FieldWidget>}
     * @memberof FieldWidgetResolver
     */
    public async updateFieldWidget(id: string, fieldWidget: Partial<IFieldWidget>, user: User, source: string = 'system'): Promise<Partial<IFieldWidget>> {
        const roles = await user.getRoles();

        this._assertNotSystemOnly(fieldWidget.widgetType, source);
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, fieldWidget);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(fieldWidget);

        const loadedFieldWidget = await FieldWidgetService.getInstance().getFieldWidgetById(id);
        const schemaUpdate = SchemaService.getInstance().getSchema("fieldWidget");
        
        //  makes a complete dataset out of partial data considering the permissions (strips forbidden fieldWidgets)
        const fieldWidgetUpdateData = schemaUpdate.build(toUpdateWithPermission as IFieldWidget, loadedFieldWidget.values);
        // The build drops a description the designer cleared, and the service's build would take the
        // stored one back: it travels on as null, so the yml loses it.
        const cleared = ConfigTypeRegistry.getInstance().clearedValues("fieldWidget", toUpdateWithPermission);

        // perform the update and getting the complete data without handling permission back
        const fieldWidgetToReturn = await FieldWidgetService.getInstance().updateFieldWidget(id, { ...fieldWidgetUpdateData.values, ...cleared } as IFieldWidget, source);

        const populatedFieldWidget = await populateByLevel({data: fieldWidgetToReturn, maxLevel: 1, exclude: [["bundle"]]});
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populatedFieldWidget); 
    }



    /**
     * Delete a FieldWidget with user context
     *
     * @param {string} id
     * @param {User} user
     * @return {*}  {Promise<void>}
     * @memberof FieldWidgetResolver
     */
    public async deleteFieldWidget(id: string, user: User, source: string = 'system'): Promise<void> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionDelete, roles, {});
        await FieldWidgetService.getInstance().deleteFieldWidget(id, source);
    }


    /**
     * Reject assigning a system-only widget through the public API. System
     * schemas wire these widgets themselves (source "system"); a request coming
     * from the REST layer must not be able to set one on a field. A no-op when
     * the widget type is absent (partial update) or not system-only.
     */
    private _assertNotSystemOnly(widgetType: IFieldWidget["widgetType"] | undefined, source: string): void {
        if (source === "system" || !widgetType) { return; }
        const type = FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(String(widgetType));
        if (type?.values?.systemOnly) {
            throw new ValidationError({
                path: ["widgetType"],
                message: "This widget is reserved for system use and cannot be assigned via the API",
                schemaName: "FieldWidget",
                readableOnUi: true,
            });
        }
    }

    /**
     * Returns all FieldWidgetTypes for api endpoints
     *
     * @param {User} user
     * @return {*}  {Promise<Array<IFieldWidgetType>>}
     * @memberof FieldWidgetResolver
     */
    public async getFieldWidgetTypes(args: {
        user: User;
        filter?: IListFilter, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IFieldWidgetTypeRecord>>> {
        const { user, filter, limit, skip, sort } = args;
        
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);
        
        const fieldWidgets = FieldWidgetTypeService.getInstance().getFieldWidgetTypes({filter, limit, skip, sort});

        const fieldWidgetsList = await Promise.all(fieldWidgets.data.map(async fieldWidget => {
            return await serveWidgetType(fieldWidget);
        }));

        // System-only widgets are wired explicitly by system schemas — never offer
        // them in the chooser list. (getFieldWidgetTypeById still returns them so
        // the admin UI can render/configure a field that already uses one.)
        const selectable = fieldWidgetsList.filter(w => !w.systemOnly);

        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(selectable), fieldWidgets.data, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: selectable.length,
        };
    }


    /**
     * Returns a specific FieldWidgetType by id for api endpoints
     *
     * @param {User} user
     * @return {*}  {Promise<IFieldWidgetType>}
     * @memberof FieldWidgetResolver
     */
    public async getFieldWidgetTypeById(id: string, user: User): Promise<Partial<IFieldWidgetTypeRecord>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const fieldWidget = FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(id);
        if (!fieldWidget) {
            return undefined;
        }
        const populatedFieldWidget = await serveWidgetType(fieldWidget);
        return LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(populatedFieldWidget), fieldWidget, (values) => permissionReadChecker.applyPermissionOnContent(values));
    }

}

export default FieldWidgetResolver;
