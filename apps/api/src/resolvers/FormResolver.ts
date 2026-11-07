import type { IForm } from "../system/forms/Form.js";
import LabelService from "../system/labels/LabelService.js";
import type { IEntity } from "../system/entities/Entity.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import Form from "../system/forms/Form.js";
import FormService from "../system/forms/FormService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import FormSchema from "../system/forms/FormSchema.js";
import Resolver from "../system/resolver/Resolver.js";
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import { MENU_POPULATE_EXCLUSIONS } from "../system/menu/menuPopulateExclusions.js";
import FilterService from "../system/filters/FilterService.js";
import Schema from "../system/schemas/Schema.js";
import FieldService from "../system/fields/FieldService.js";
import SchemaService from "../system/schemas/SchemaService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import { ENTITY_STRUCTURE_ACTIONS, userHasEntityContentAccess } from "../system/permissions/entityConfigAccess.js";
import { subjectOf } from "../system/permissions/PermissionChecker.js";

/**
 * @file Form resolver: listing, reading, creating and updating form configs, gated on the Form
 * permission and, for reads, on a content right (read, create or update) on the form's entity.
 * What a user reads, its `_label` included, goes through the user's read mask. A populated menu
 * keeps its workflow arm's target as a bare hid (MENU_POPULATE_EXCLUSIONS). The entity merged under
 * `entity` is populated one level below the answer's top (depthOffset 1), so none of its records
 * sits deeper than MAX_VALUE_DEPTH in the answer.
 */


const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a Form",
    type: "allow",
    schema: `Form`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Form",
    type: "allow",
    schema: `Form`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Form",
    type: "allow",
    schema: `Form`,
    actions: ["create"],
});


/**
 * Service singleton to work with forms
 *
 * @class FormService
 */
class FormResolver {
    private static instance: FormResolver;
    
    /**
     * Creates an instance of FormService.
     * @memberof FormService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): FormResolver {
        if (!FormResolver.instance) {
            FormResolver.instance = new FormResolver();
        }

        return FormResolver.instance;
    }


    private async _populate (props: {data: Form}): Promise<IForm> {
        const {data} = props;

        let output: IForm = await populateByLevel({data, maxLevel: 3, exclude: [["bundle"]], excludeByType: MENU_POPULATE_EXCLUSIONS}) as IForm;

        // Populate Entitiy
        const entity = await Resolver.resolve("Entity", data.entity);
        // Merged under `entity`, one level below the answer's top.
        const completePopulatedEntity = await populateByLevel({data: entity, exclude: [["bundle"]], excludeByType: MENU_POPULATE_EXCLUSIONS, noFieldWidgets: true, depthOffset: 1}) as IEntity;
        (completePopulatedEntity as any).fields = await populateSchemaWidgets(completePopulatedEntity.fields as unknown as ISchema);
        output.entity = completePopulatedEntity;

         // Populate Layouts
         for (const [index, layout] of data.layouts.entries()) {
            const link = await Resolver.resolve("Layout", layout.layout as string);
            output.layouts[index].layout = link.cloneValues();
        }

        return output;
    }

    /**
     * Returns all Forms for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Form>>}
     * @memberof FormResolver
     */
    public async getForms(args: {
        user: User;
        filter?: IFilter<IForm>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IForm>>> {
        const { user, limit, skip, sort } = args;

        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("form");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            fields: {
                ...args.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        const forms = FormService.getInstance().getForms({filter, limit, skip, sort});
        // Drop forms whose entity the user has no content right on, so a list read
        // does not leak the existence/structure of configs they can't use.
        const accessibleForms = forms.data.filter(item => userHasEntityContentAccess(item.entity, roles, ENTITY_STRUCTURE_ACTIONS, subjectOf(user)));
        const formsList = await Promise.all(accessibleForms.map(async item => await this._populate({data: item})));

        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(formsList), accessibleForms, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: formsList.length,
        };
    }


    /**
     * Returns a specific Form by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Form>}
     * @memberof FormResolver
     */
    public async getFormById(id: string, user: User): Promise<Partial<IForm>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const form = FormService.getInstance().getFormById(id);
        if (!form) {
            return undefined;
        }

        // Couple config read to the underlying entity: reading a form's fields
        // requires a content right (read/create/update) on its entity, so the
        // structure of a form for an entity the user cannot touch stays hidden.
        if (!userHasEntityContentAccess(form.entity, roles, ENTITY_STRUCTURE_ACTIONS, subjectOf(user))) {
            throw new PermissionError(permissionRead);
        }

        let output: IForm;
        if (form.entity) {
            output =  await this._populate({data: form});
        } else {
            output = form.cloneValues();
        }

        return LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(output), form, (values) => permissionReadChecker.applyPermissionOnContent(values));
    }


    /**
     * Creates a Form with user context
     *
     * @param {IForm} form
     * @param {User} user
     * @return {*}  {Promise<Form>}
     * @memberof FormResolver
     */
    public async createForm(form: IForm, user: User, source: string = 'system'): Promise<Partial<IForm>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, form);


        // get schema with permissions
        const schema = SchemaService.getInstance().getSchema("form");
        const formToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(form) as IForm,
            _hid: undefined,
            type: "form",
        });
        const formCreated = await FormService.getInstance().createForm(formToCreate.values as IForm, source);


        const populated =  await this._populate({data: formCreated});

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populated);
    }

    /**
     * Update a Form with user context
     *
     * @param {IForm} form
     * @param {User} user
     * @return {*}  {Promise<Form>}
     * @memberof FormResolver
     */
    public async updateForm(id: string, form: Partial<IForm>, user: User, source: string = 'system'): Promise<Partial<IForm>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, form);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(form);


        // The service builds the partial update against the stored form ONCE (omitted keys keep
        // their value, `null` clears). Building here first and handing the complete dataset on
        // would drop a cleared key, and the service's build would then read that as "omitted" and
        // resurrect the old value — e.g. a slot mapping's widget after a reorder in the designer.
        const formCreated = await FormService.getInstance().updateForm(id, toUpdateWithPermission as IForm, source);


        const populated = await this._populate({data: formCreated});
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populated);
    }


    public async getFormSchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const schema = new FormSchema();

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

export default FormResolver;
