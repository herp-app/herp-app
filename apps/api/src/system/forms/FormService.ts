import type { IForm } from "./Form.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import Form from "./Form.js";
import FormSchema from "./FormSchema.js";
import SchemaService from "../schemas/SchemaService.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import Filter from "../filters/Filter.js";
import { Query } from "mingo";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";

/**
 * @file Registry of Forms: loads system and configured forms, creates/updates them through
 * MigrationService (incl. the host presentation defaults), and answers lookups.
 */

class FormService {
    private static instance: FormService;

    private forms: Array<Form> = [];

    public static getInstance(): FormService {
        if (!FormService.instance) {
            FormService.instance = new FormService();
        }

        return FormService.instance;
    }

    private constructor() {}

    /**
     * Rebuild the forms from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this.forms], () => this.init());
    }

    public async init() {
        // Load system forms
        const systemForms = SystemConfigurationService.getInstance().getConfigurationsByType("form");
        for (const configuration of systemForms) {
            const schema = new FormSchema();
            schema.protectFields(configuration.protectedFields);
            let newForm = schema.build(configuration.configuration as IForm);
            this.forms.push(newForm);
        }

        // Load forms from configurations
        const configurationService = ConfigurationService.getInstance();
        const configForms = await configurationService.getConfigurationsByType("form");
        for (const configuration of configForms) {
            await setConfiguration<IForm, FormSchema, Form>(
                configuration as IForm,
                SchemaService.getInstance().getSchema("form") as FormSchema,
                this.forms,
                form => form.name === (configuration as IForm).name && form.bundle.toString() === (configuration as IForm).bundle.toString(),
            );
        }
    }


    /**
     * Creates a new form
     *
     * @param {IForm} formConfiguration
     * @return {*}  {Promise<Form>}
     * @memberof FormService
     */
    /**
     * Resolves a bundle HID to the bundle's name for migration operations.
     */
    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) throw new Error(`Bundle "${bundleHid}" not found`);
        return bundle.name;
    }


    public async createForm(formConfiguration: IForm, source: string = 'system'): Promise<Form> {
        const schema = SchemaService.getInstance().getSchema("form");
        const newForm = schema.build(formConfiguration);

        const existingFormArrayIndex = this.forms.findIndex(form => form.name === formConfiguration.name && form.bundle.toString() === formConfiguration.bundle); // name property has to be unique

        if (existingFormArrayIndex < 0) {
            this.forms.push(newForm);
            const values = newForm.values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                source,
                `Create form ${values.name}`,
                [{ action: 'ensureForm', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    description: values.description,
                    headerTitle: values.headerTitle,
                    defaultFieldDesign: values.defaultFieldDesign ?? null,
                    defaultLabelPlacement: values.defaultLabelPlacement ?? null,
                    entity: values.entity?.toString(),
                    layouts: values.layouts,
                    actions: values.actions?.map(a => a?.toString()),
                    actionLayout: values.actionLayout,
                    contextSchema: values.contextSchema,
                }}],
            );
            return newForm;
        } else {
            throw new Error(`The Form ${newForm.name} can not be created. The form already exists.`);
        }
    }


    /**
     * Updates an existing form
     *
     * @param {IForm} formConfiguration
     * @return {*}  {Promise<Form>}
     * @memberof FormService
     */
    public async updateForm(id: string, formConfiguration: IForm, source: string = 'system'): Promise<Form> {

        const existingFormArrayIndex = this.forms.findIndex(form => form._hid.toString() === id); // name property has to be unique

        if (existingFormArrayIndex >= 0) {
            this.forms[existingFormArrayIndex] = this.forms[existingFormArrayIndex].schema.build(formConfiguration, this.forms[existingFormArrayIndex].values);
            const values = this.forms[existingFormArrayIndex].values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                source,
                `Update form ${values.name}`,
                [{ action: 'ensureForm', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    description: values.description,
                    headerTitle: values.headerTitle,
                    defaultFieldDesign: values.defaultFieldDesign ?? null,
                    defaultLabelPlacement: values.defaultLabelPlacement ?? null,
                    entity: values.entity?.toString(),
                    layouts: values.layouts,
                    actions: values.actions?.map(a => a?.toString()),
                    actionLayout: values.actionLayout,
                    contextSchema: values.contextSchema,
                }}],
            );
            return this.forms[existingFormArrayIndex];
        } else {
            throw new Error(`The Form ${formConfiguration.name} with the id ${id} does not exist.`);
        }
    }



    /**
     * Returns a forms with a specific id
     *
     * @return {*}  {Array<Form>}
     * @memberof FormService
     */
    getFormById(id: string): Form {
        return this.forms.find(form => form._hid.toString() === id);
    }



    /**
     * Returns all available forms
     *
     * @return {*}  {Array<Form>}
     * @memberof FormService
     */
    getForms(args?: { 
        limit?: number; 
        skip?: number; 
        sort?: any; 
        filter?: Filter;
    }): IListResponse<Form> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });

            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            const query = new Query(filter.fields);

            // _values now holds primitive hid strings — mingo's `$eq`
            // matches directly, no JSON roundtrip needed.
            const docs = this.forms.map(f => f.values);
            const count = query.find(docs).count();

            const byHid = new Map<string, Form>();
            for (const f of this.forms) byHid.set(f._hid.toString(), f);

            const sorted = query.find<IForm>(docs)
                .sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit)
                .all();

            const data: Form[] = [];
            for (const raw of sorted) {
                if (!raw?._hid) continue;
                const f = byHid.get(String(raw._hid));
                if (f) data.push(f);
            }

            return { data, length: count };
        }

        return {
            data: this.forms,
            length: this.forms.length,
        };
    }
}

export default FormService;