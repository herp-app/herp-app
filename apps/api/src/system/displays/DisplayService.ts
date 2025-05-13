import ConfigurationDAO from "../configurations/ConfigurationDAO";
import ConfigurationService from "../configurations/ConfigurationService";
import SystemConfigurationService from "../configurations/SystemConfigurationService";
import Display, { IDisplay } from "./Display";
import DisplaySchema from "./DisplaySchema";
import * as _ from 'lodash';
import SchemaService from "../schemas/SchemaService";
import { setConfiguration } from "../configurations/ConfigurationUtils";
import { IListResponse, IListSort } from "../utils/query/IQuery";
import { buildQueryParameters } from "../utils/query/QueryUtils";
import { Query } from "mingo";
import Filter from "../filters/Filter";

class DisplayService {
    private static instance: DisplayService;

    private _displays: Array<Display> = [];

    public static getInstance(): DisplayService {
        if (!DisplayService.instance) {
            DisplayService.instance = new DisplayService();
        }

        return DisplayService.instance;
    }

    private constructor() {}

    public async init() {
        // Load system displays
        const systemDisplays = SystemConfigurationService.getInstance().getConfigurationsByType("display");
        for (const configuration of systemDisplays) {
            const schema = new DisplaySchema();
            schema.protectFields(configuration.protectedFields);
            let newDisplay = schema.build(configuration.configuration as IDisplay);
            this._displays.push(newDisplay);
        }

        // Load displays from configurations
        const configurationService = ConfigurationService.getInstance();
        const configDisplays = await configurationService.getConfigurationsByType("display");
        for (const configuration of configDisplays) {
            setConfiguration<IDisplay, DisplaySchema, Display>(configuration as IDisplay, new DisplaySchema(), this._displays, display => display.name === configuration.name && display.bundle.toString() === configuration.bundle);
        }
    }

    /**
     * Creates a new display
     *
     * @param {IDisplay} displayConfiguration
     * @return {*}  {Promise<Display>}
     * @memberof DisplayService
     */
    public async createDisplay(displayConfiguration: IDisplay): Promise<Display> {
        const schema = SchemaService.getInstance().getSchema("display");
        const newDisplay = schema.build(displayConfiguration);

        const existingDisplayArrayIndex = this._displays.findIndex(display => display.name === displayConfiguration.name && display.bundle.toString() === displayConfiguration.bundle); // name property has to be unique

        if (existingDisplayArrayIndex < 0) {
            this._displays.push(newDisplay);
            await ConfigurationDAO.getInstance().set(newDisplay.values);
            return newDisplay;
        } else {
            throw new Error(`The Display ${newDisplay.name} can not be created. The display already exists.`);
        }
    }


    /**
     * Updates an existing display
     *
     * @param {IDisplay} displayConfiguration
     * @return {*}  {Promise<Display>}
     * @memberof DisplayService
     */
    public async updateDisplay(id: string, displayConfiguration: IDisplay): Promise<Display> {

        const existingDisplayArrayIndex = this._displays.findIndex(display => display._hid.toString() === id); // name property has to be unique

        if (existingDisplayArrayIndex >= 0) {
            this._displays[existingDisplayArrayIndex] = this._displays[existingDisplayArrayIndex].schema.build(displayConfiguration, this._displays[existingDisplayArrayIndex].values);
            await ConfigurationDAO.getInstance().set(this._displays[existingDisplayArrayIndex].values);
            return this._displays[existingDisplayArrayIndex];
        } else {
            throw new Error(`The Display ${displayConfiguration.name} with the id ${id} does not exist.`);
        }
    }



    /**
     * Returns a displays with a specific id
     *
     * @return {*}  {Array<Display>}
     * @memberof DisplayService
     */
    getDisplayById(id: string): Display {
        return this._displays.find(display => display._hid.toString() === id);
    }



    /**
     * Returns all available displays
     *
     * @return {*}  {Array<Display>}
     * @memberof DisplayService
     */
    getDisplays(args?: { limit?: number; skip?: number; sort?: IListSort; filter?: Filter; }): IListResponse<Display> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            let cursor = query.find(this._displays);
            const count = query.find(this._displays).count();

            const list = cursor.all() as Array<Display>;

            return {
                data: list,
                length: count,
            };
        }

        return {
            data: this._displays,
            length: this._displays.length,
        };
    }
}

export default DisplayService;