import type { IFieldMigrationDecision } from "herp-types";
import LabelService from "../system/labels/LabelService.js";
import type { IFields } from "../system/fields/fields/index.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IFilter } from "../system/filters/Filter.js";
import PermissionService from "../system/permissions/PermissionService.js";
import type { IField, IFieldPopulated } from "../system/fields/Field.js";
import FieldService from "../system/fields/FieldService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";

/**
 * @file Resolver of field configurations: lists, reads, creates and updates fields and serves the
 * field types, behind the field permissions; what a user reads, its `_label` included, goes
 * through the user's read mask.
 */

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a Field",
    type: "allow",
    schema: `Field`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Field",
    type: "allow",
    schema: `Field`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Field",
    type: "allow",
    schema: `Field`,
    actions: ["create"],
});


/**
 * Service singleton to work with fields
 *
 * @class FieldService
 */
class FieldResolver {
    private static instance: FieldResolver;
    
    /**
     * Creates an instance of FieldService.
     * @memberof FieldService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): FieldResolver {
        if (!FieldResolver.instance) {
            FieldResolver.instance = new FieldResolver();
        }

        return FieldResolver.instance;
    }


    /**
     * Returns all Fields for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Field>>}
     * @memberof FieldResolver
     */
    public async getFields(args: {
        user: User;
        filter?: IFilter<IField>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IFieldPopulated>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filter: IFilter = {
            fields: {
                ...args?.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        
        const fields = FieldService.getInstance().getFields({filter, limit, skip, sort});

        const fieldsList = await Promise.all(fields.data.map(async field => {
            const populatedField = await populateByLevel({data: field, exclude: [["bundle"]]});
            return populatedField as IFieldPopulated;
        }));

        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(fieldsList), fields.data, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: fields.length,
        };
    }

    /**
     * Returns a specific Field by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Field>}
     * @memberof FieldResolver
     */
    public async getFieldById(id: string, user: User): Promise<Partial<IFieldPopulated>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const field = FieldService.getInstance().getFieldById(id);
        const populatedField = await populateByLevel({data: field, exclude: [["bundle"]]});
        return LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(populatedField), field, (values) => permissionReadChecker.applyPermissionOnContent(values));
    }


    /**
     * Creates a Field with user context
     *
     * @param {IField} field
     * @param {User} user
     * @return {*}  {Promise<Field>}
     * @memberof FieldResolver
     */
    public async createField(field: IField, user: User, source: string = 'system'): Promise<Partial<IField>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, field);

        const schema = FieldService.getInstance().getFieldSchemaByName(field.fieldType);
        const fieldToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(field) as IField,
        });
        const fieldToReturn = await FieldService.getInstance().createField(fieldToCreate.values as IFields, source);


        const populatedFieldToReturn = await populateByLevel({data: fieldToReturn, exclude: [["bundle"]]});
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populatedFieldToReturn);
    }


    /**
     * Update a Field with user context
     *
     * @param {IField} field
     * @param {User} user
     * @return {*}  {Promise<Field>}
     * @memberof FieldResolver
     */
    public async updateField(id: string, field: Partial<IField>, user: User, source: string = 'system', decisions?: Array<IFieldMigrationDecision>): Promise<Partial<IField>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, field);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(field);

        const loadedField = await FieldService.getInstance().getFieldById(id);
        const schemaUpdate = loadedField.schema;
        
        //  makes a complete dataset out of partial data considering the permissions (strips forbidden fields)
        const fieldUpdateData = schemaUpdate.build(toUpdateWithPermission as IField, loadedField.values);

        // perform the update; `decisions` is side-band data-migration context, NOT part of the field
        // schema — pass it straight through (schema.build above already dropped any non-schema key).
        const fieldToReturn = await FieldService.getInstance().updateField(id, fieldUpdateData.values as IFields, source, decisions);


        const populatedFieldToReturn = await populateByLevel({data: fieldToReturn, exclude: [["bundle"]]});
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populatedFieldToReturn);
    }

    public async getFieldTypes(user: User): Promise<Array<{fieldType: string, label: string, description: string, schema: ISchema}>> {
        const roles = await user.getRoles();

        PermissionService.getInstance().checkPermission(permissionRead, roles);

        const fieldTypes = FieldService.getInstance().getFieldTypes();

        // Some fields are for system use only. pick them out here
        const fieldsAllowedToUse = fieldTypes.filter(field => !["keyValue", "schema", "unknown", "hid"].includes(field.fieldType));

        return Promise.all(fieldsAllowedToUse.map(async field => ({
            fieldType: field.fieldType,
            label: field.fieldInformation.label,
            description: field.fieldInformation.description,
            schema: await populateSchemaWidgets(field.schema.getDefinition()),
        })));
    }


}

export default FieldResolver;
