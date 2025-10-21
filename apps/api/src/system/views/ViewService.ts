import type { IView } from "./View.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { consoleLog } from "../utils/helper.js";
import View from "./View.js";
import ViewSchema from "./ViewSchema.js";
import _ from 'lodash';
import SchemaService from "../schemas/SchemaService.js";
import Filter from "../filters/Filter.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";

class ViewService {
    private static instance: ViewService;
    private constructor() {}
    private _views: Array<View> = [];

    public static getInstance(): ViewService {
        if (!ViewService.instance) {
            ViewService.instance = new ViewService();
        }

        return ViewService.instance;
    }

    public async init() {
        // Load system views
        const systemViews = SystemConfigurationService.getInstance().getConfigurationsByType("view");
        for (const configuration of systemViews) {
            const schema = new ViewSchema();
            schema.protectFields(configuration.protectedFields);
            let newView = schema.build(configuration.configuration as IView);
            this._views.push(newView);
        }

        // Load views from configurations
        const configurationService = ConfigurationService.getInstance();
        const configViews = await configurationService.getConfigurationsByType("view");
        for (const configuration of configViews) {
            this._setView(configuration as IView);
        }
    }

    /**
     * Creates or updates an view with given data depending if the view exists already or not.
     *
     * @param {IView} viewConfiguration
     * @return {*}  {View}
     * @memberof ViewService
     */
     private _setView(configuration: IView): View {
        let saveBack: boolean = false; // at the and if saveBack is true the configuration will be updating on the filesystem
        let viewConfiguration = configuration;
        const schema = SchemaService.getInstance().getSchema("view");


        // validate data with the view schema
        try {
            const newView = schema.build(viewConfiguration);

            // if the schema manipulates the data e.g. missing _hid then we have to save it back to configuration files.
            if (!_.isEqual(configuration, newView.values)) {
                viewConfiguration = newView.values;
                saveBack = true;
            }


            const existingViewArrayIndex = this._views.findIndex(view => view.name === viewConfiguration.name && view.bundle.toString() === viewConfiguration.bundle.toString());

            if (existingViewArrayIndex >= 0) {
                this._views[existingViewArrayIndex] = this._views[existingViewArrayIndex].schema.build(viewConfiguration, this._views[existingViewArrayIndex].values);
                if (saveBack) {
                    ConfigurationDAO.getInstance().set(this._views[existingViewArrayIndex].values);
                }
                return this._views[existingViewArrayIndex];
            } else {
                    this._views.push(newView);
                    if (saveBack) {
                        ConfigurationDAO.getInstance().set(newView.values);
                    }
                    return newView;
            }
        } catch (e) {
            consoleLog(`The configuration ${viewConfiguration.name} is not valid`, e);
        }
    }


    /**
     * Returns all available views
     *
     * @return {*}  {Array<View>}
     * @memberof ViewService
     */
     getViews(args?: { limit?: number; skip?: number; sort?: IListSort; filter?: Filter; }): IListResponse<View> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            let cursor = query.find(this._views);
            const count = query.find(this._views).count();

            const list = cursor.all() as Array<View>;

            return {
                data: list,
                length: count,
            };
        }

        return {
            data: this._views,
            length: this._views.length,
        };
    }


    /**
     * Returns a views with a specific id
     *
     * @return {*}  {Array<View>}
     * @memberof ViewService
     */
    getViewById(id: string): View {
        return this._views.find(view => view._hid.toString() === id);
    }


    /**
     * Creates a new view
     *
     * @param {IView} viewConfiguration
     * @return {*}  {Promise<View>}
     * @memberof ViewService
     */
        public async createView(viewConfiguration: IView): Promise<View> {
        const schema = SchemaService.getInstance().getSchema("view");
        const newView = schema.build(viewConfiguration);

        const existingViewArrayIndex = this._views.findIndex(view => view.name === viewConfiguration.name && view.bundle.toString() === viewConfiguration.bundle.toString()); // name property has to be unique

        if (existingViewArrayIndex < 0) {
            this._views.push(newView);
            await ConfigurationDAO.getInstance().set(newView.values);
            return newView;
        } else {
            throw new Error(`The View ${newView.name} can not be created. The view already exists.`);
        }
    }


    /**
     * Updates an existing view
     *
     * @param {IView} viewConfiguration
     * @return {*}  {Promise<View>}
     * @memberof ViewService
     */
     public async updateView(id: string, viewConfiguration: IView): Promise<View> {

        const existingViewArrayIndex = this._views.findIndex(view => view._hid.toString() === id); // name property has to be unique

        if (existingViewArrayIndex >= 0) {
            this._views[existingViewArrayIndex] = this._views[existingViewArrayIndex].schema.build(viewConfiguration, this._views[existingViewArrayIndex].values);
            await ConfigurationDAO.getInstance().set(this._views[existingViewArrayIndex].values);
            return this._views[existingViewArrayIndex];
        } else {
            throw new Error(`The View ${viewConfiguration.name} with the id ${id} does not exist.`);
        }
    }
}

export default ViewService;