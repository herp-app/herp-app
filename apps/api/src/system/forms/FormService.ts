import type { IForm } from "./Form.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { consoleLog } from "../utils/helper.js";
import Form from "./Form.js";
import FormSchema from "./FormSchema.js";
import _ from 'lodash';
import SchemaService from "../schemas/SchemaService.js";
import Filter from "../filters/Filter.js";
import { Query } from "mingo";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";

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
            this._setForm(configuration as IForm);
        }
    }

    /**
     * Creates or updates an form with given data depending if the form exists already or not.
     *
     * @param {IForm} formConfiguration
     * @return {*}  {Form}
     * @memberof FormService
     */
     private _setForm(configuration: IForm): Form {
        let saveBack: boolean = false; // at the and if saveBack is true the configuration will be updating on the filesystem
        let formConfiguration = configuration;
        const schema = SchemaService.getInstance().getSchema("form");


        // validate data with the form schema
        try {
            const newForm = schema.build(formConfiguration);

            // if the schema manipulates the data e.g. missing _hid then we have to save it back to configuration files.
            if (!_.isEqual(configuration, newForm.values)) {
                formConfiguration = newForm.values;
                saveBack = true;
            }


            const existingFormArrayIndex = this.forms.findIndex(form => form.name === formConfiguration.name && form.bundle.toString() === formConfiguration.bundle.toString());

            if (existingFormArrayIndex >= 0) {
                this.forms[existingFormArrayIndex] = this.forms[existingFormArrayIndex].schema.build(formConfiguration, this.forms[existingFormArrayIndex].values);
                if (saveBack) {
                    ConfigurationDAO.getInstance().set(this.forms[existingFormArrayIndex].values);
                }
                return this.forms[existingFormArrayIndex];
            } else {
                    this.forms.push(newForm);
                    if (saveBack) {
                        ConfigurationDAO.getInstance().set(newForm.values);
                    }
                    return newForm;
            }
        } catch (e) {
            consoleLog(`The configuration ${formConfiguration.name} is not valid`, e);
        }
    }


    /**
     * Creates a new form
     *
     * @param {IForm} formConfiguration
     * @return {*}  {Promise<Form>}
     * @memberof FormService
     */
    public async createForm(formConfiguration: IForm): Promise<Form> {
        const schema = SchemaService.getInstance().getSchema("form");
        const newForm = schema.build(formConfiguration);

        const existingFormArrayIndex = this.forms.findIndex(form => form.name === formConfiguration.name && form.bundle.toString() === formConfiguration.bundle); // name property has to be unique

        if (existingFormArrayIndex < 0) {
            this.forms.push(newForm);
            await ConfigurationDAO.getInstance().set(newForm.values);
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
    public async updateForm(id: string, formConfiguration: IForm): Promise<Form> {

        const existingFormArrayIndex = this.forms.findIndex(form => form._hid.toString() === id); // name property has to be unique

        if (existingFormArrayIndex >= 0) {
            this.forms[existingFormArrayIndex] = this.forms[existingFormArrayIndex].schema.build(formConfiguration, this.forms[existingFormArrayIndex].values);
            await ConfigurationDAO.getInstance().set(this.forms[existingFormArrayIndex].values);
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

            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);

            const formsRaw = this.forms.map(f => f.getValuesSave()); // To get filter work we need extracted raw values
            let cursor = query.find<IForm>(formsRaw);

            const count = query.find(formsRaw).count();

            cursor.sort(queryParams.sort)
            .skip(queryParams.skip)
            .limit(queryParams.limit);
            
            const list = cursor.all();

            return {
                data: _.intersectionWith(this.forms, list, (a, b) => a._hid.toString() === b._hid.toString()), // filter from result to return real instance
                length: count,
            };
        }

        return {
            data: this.forms,
            length: this.forms.length,
        };
    }
}

export default FormService;