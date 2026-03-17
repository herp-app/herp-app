import type { IFieldWidget } from "./FieldWidget.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import _ from 'lodash';
import { setConfiguration } from "../configurations/ConfigurationUtils.js";
import FieldWidget from "./FieldWidget.js";
import FieldWidgetSchema from "./FieldWidgetSchema.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import SchemaService from "../schemas/SchemaService.js";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import Filter from "../filters/Filter.js";

/**
 * Service singleton to work with layouts
 *
 * @class FieldWidgetService
 */
class FieldWidgetService {
    private static instance: FieldWidgetService;

    private _widgets: Array<FieldWidget> = [];

    public static getInstance(): FieldWidgetService {
        if (!FieldWidgetService.instance) {
            FieldWidgetService.instance = new FieldWidgetService();
        }

        return FieldWidgetService.instance;
    }

    private constructor() {}

    public async init() {

        const systemFieldWidgets = SystemConfigurationService.getInstance().getConfigurationsByType("fieldWidget");
        for (const configuration of systemFieldWidgets) {
            const schema = new FieldWidgetSchema();
            schema.protectFields(configuration.protectedFields);
            let newWidget = schema.build(configuration.configuration as IFieldWidget);
            this._widgets.push(newWidget);
        }

        // Load fieldWidget from configurations
        const configurationService = ConfigurationService.getInstance();
        const configFieldWidgets = await configurationService.getConfigurationsByType("fieldWidget");
        for (const configuration of configFieldWidgets) {
            setConfiguration<IFieldWidget, FieldWidgetSchema, FieldWidget>(configuration as IFieldWidget, new FieldWidgetSchema(), this._widgets, widget => widget.name === configuration.name && widget.bundle.toString() === configuration.bundle);
        }
    }

    /**
     * Returns a field widget with a specific id
     *
     * @return {*}  {Array<FieldWidget>}
     * @memberof FieldWidgetService
     */
     getFieldWidgetById(id: string): FieldWidget {
        return this._widgets.find(widget => widget._hid.toString() === id);
    }


    /**
     * Returns all available widgets
     *
     * @return {*}  {Array<FieldWidget>}
     * @memberof FieldWidgetService
     */
     getFieldWidgets(args?: { 
        limit?: number; 
        skip?: number; 
        sort?: IListSort; 
        filter?: Filter; 
     }): IListResponse<FieldWidget> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            let cursor = query.find<FieldWidget>(this._widgets);

            const count = query.find(this._widgets).count();
            
            cursor.sort(queryParams.sort)
            .skip(queryParams.skip)
            .limit(queryParams.limit);
            
            const list = cursor.all();

            return {
                data: list,
                length: count,
            };
        }

        return {
            data: this._widgets,
            length: this._widgets.length,
        };
    }


    /**
     * Creates a new FieldWidget
     *
     * @param {IFieldWidget} fieldWidgetConfiguration
     * @return {*}  {Promise<FieldWidget>}
     * @memberof FieldWidgetService
     */
    public async createFieldWidget(fieldWidgetConfiguration: IFieldWidget): Promise<FieldWidget> {
        const schema = SchemaService.getInstance().getSchema("fieldWidget");
        const newFieldWidget = schema.build(fieldWidgetConfiguration);

        const existingFieldWidgetArrayIndex = this._widgets.findIndex(fieldWidget => fieldWidget.name === fieldWidgetConfiguration.name && fieldWidget.bundle.toString() === fieldWidgetConfiguration.bundle); // name property has to be unique

        if (existingFieldWidgetArrayIndex < 0) {
            this._widgets.push(newFieldWidget);
            await ConfigurationDAO.getInstance().set(newFieldWidget.values);
            return newFieldWidget;
        } else {
            throw new Error(`The FieldWidget ${newFieldWidget.name} can not be created. The fieldWidget already exists.`);
        }
    }


    /**
     * Updates an existing fieldWidget
     *
     * @param {IFieldWidget} fieldWidgetConfiguration
     * @return {*}  {Promise<FieldWidget>}
     * @memberof FieldWidgetService
     */
    public async updateFieldWidget(id: string, fieldWidgetConfiguration: IFieldWidget): Promise<FieldWidget> {

        const existingFieldWidgetArrayIndex = this._widgets.findIndex(fieldWidget => fieldWidget._hid.toString() === id); // name property has to be unique

        if (existingFieldWidgetArrayIndex >= 0) {
            this._widgets[existingFieldWidgetArrayIndex] = this._widgets[existingFieldWidgetArrayIndex].schema.build(fieldWidgetConfiguration, this._widgets[existingFieldWidgetArrayIndex].values);
            await ConfigurationDAO.getInstance().set(this._widgets[existingFieldWidgetArrayIndex].values);
            return this._widgets[existingFieldWidgetArrayIndex];
        } else {
            throw new Error(`The FieldWidget ${fieldWidgetConfiguration.name} with the id ${id} does not exist.`);
        }
    }


    /**
     * Deletes an existing fieldWidget
     *
     * @param {string} id
     * @return {*}  {Promise<void>}
     * @memberof FieldWidgetService
     */
    public async deleteFieldWidget(id: string): Promise<void> {
        const existingFieldWidgetArrayIndex = this._widgets.findIndex(fieldWidget => fieldWidget._hid.toString() === id);

        if (existingFieldWidgetArrayIndex >= 0) {
            const widget = this._widgets[existingFieldWidgetArrayIndex];
            this._widgets.splice(existingFieldWidgetArrayIndex, 1);
            // Soft-delete: mark as deleted and persist
            await ConfigurationDAO.getInstance().set({ ...widget.values, deleted: true });
        } else {
            throw new Error(`The FieldWidget with the id ${id} does not exist.`);
        }
    }

}

// Singleton export
export default FieldWidgetService;