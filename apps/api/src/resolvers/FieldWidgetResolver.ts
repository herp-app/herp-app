import type { IFieldWidget } from "../system/fieldWidgets/FieldWidget.js";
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
            data: permissionReadChecker.applyPermissionOnContents(fieldWidgetsList),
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
        return permissionReadChecker.applyPermissionOnContent(populatedFieldWidget); 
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

        // perform the update and getting the complete data without handling permission back
        const fieldWidgetToReturn = await FieldWidgetService.getInstance().updateFieldWidget(id, fieldWidgetUpdateData.values as IFieldWidget, source);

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
        if (source === "system" || !widgetType) return;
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
    }): Promise<IListResponse<Partial<IFieldWidgetType>>> {
        const { user, filter, limit, skip, sort } = args;
        
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);
        
        const fieldWidgets = FieldWidgetTypeService.getInstance().getFieldWidgetTypes({filter, limit, skip, sort});

        const fieldWidgetsList = await Promise.all(fieldWidgets.data.map(async fieldWidget => {
            let populatedFieldWidget = await populateByLevel({data: fieldWidget, exclude: [["bundle"]]}) as Partial<IFieldWidgetType>;
            if (populatedFieldWidget.configurationSchema) {
                populatedFieldWidget.configurationSchema = await populateSchemaWidgets(populatedFieldWidget.configurationSchema);
            }
            return populatedFieldWidget as IFieldWidgetType;
        }));

        // System-only widgets are wired explicitly by system schemas — never offer
        // them in the chooser list. (getFieldWidgetTypeById still returns them so
        // the admin UI can render/configure a field that already uses one.)
        const selectable = fieldWidgetsList.filter(w => !w.systemOnly);

        return {
            data: permissionReadChecker.applyPermissionOnContents(selectable),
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
    public async getFieldWidgetTypeById(id: string, user: User): Promise<Partial<IFieldWidgetType>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const fieldWidget = FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(id);
        let populatedFieldWidget = await populateByLevel({data: fieldWidget, exclude: [["bundle"]]}) as Partial<IFieldWidgetType>
        if (populatedFieldWidget.configurationSchema) {
            populatedFieldWidget.configurationSchema = await populateSchemaWidgets(populatedFieldWidget.configurationSchema);
        }
        return permissionReadChecker.applyPermissionOnContent(populatedFieldWidget); 
    }

}

export default FieldWidgetResolver;
