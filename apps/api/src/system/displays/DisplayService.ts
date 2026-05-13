import type { IDisplay } from "./Display.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Display from "./Display.js";
import DisplaySchema from "./DisplaySchema.js";
import SchemaService from "../schemas/SchemaService.js";
import { setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import Filter from "../filters/Filter.js";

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
            await setConfiguration<IDisplay, DisplaySchema, Display>(configuration as IDisplay, new DisplaySchema(), this._displays, display => display.name === configuration.name && display.bundle.toString() === configuration.bundle);
        }
    }

    /**
     * Creates a new display
     *
     * @param {IDisplay} displayConfiguration
     * @return {*}  {Promise<Display>}
     * @memberof DisplayService
     */
    /**
     * Resolves a bundle HID to the bundle's name for migration operations.
     */
    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) throw new Error(`Bundle "${bundleHid}" not found`);
        return bundle.name;
    }


    public async createDisplay(displayConfiguration: IDisplay, source: string = 'system'): Promise<Display> {
        const schema = SchemaService.getInstance().getSchema("display");
        const newDisplay = schema.build(displayConfiguration);

        const existingDisplayArrayIndex = this._displays.findIndex(display => display.name === displayConfiguration.name && display.bundle.toString() === displayConfiguration.bundle); // name property has to be unique

        if (existingDisplayArrayIndex < 0) {
            this._displays.push(newDisplay);
            const values = newDisplay.values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                source,
                `Create display ${values.name}`,
                [{ action: 'ensureDisplay', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    description: values.description,
                    entity: values.entity?.toString(),
                    layouts: values.layouts,
                    widgetOverrides: values.widgetOverrides,
                }}],
            );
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
    public async updateDisplay(id: string, displayConfiguration: IDisplay, source: string = 'system'): Promise<Display> {

        const existingDisplayArrayIndex = this._displays.findIndex(display => display._hid.toString() === id); // name property has to be unique

        if (existingDisplayArrayIndex >= 0) {
            this._displays[existingDisplayArrayIndex] = this._displays[existingDisplayArrayIndex].schema.build(displayConfiguration, this._displays[existingDisplayArrayIndex].values);
            const values = this._displays[existingDisplayArrayIndex].values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                source,
                `Update display ${values.name}`,
                [{ action: 'ensureDisplay', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    description: values.description,
                    entity: values.entity?.toString(),
                    layouts: values.layouts,
                    widgetOverrides: values.widgetOverrides,
                }}],
            );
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

            // ReferenceValue fields (e.g. `entity`) only $eq-compare against strings if we serialize to raw values first — same pattern as FormService.getForms.
            const displaysRaw = this._displays.map(d => d.getValuesSave()) as IDisplay[];
            let cursor = query.find<IDisplay>(displaysRaw);
            const count = query.find(displaysRaw).count();

            cursor.sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit);

            const list = cursor.all() as IDisplay[];

            // Map filter result back to real Display instances by _hid.
            const data = list
                .map(item => this._displays.find(d => d._hid.toString() === item._hid?.toString()))
                .filter((d): d is Display => !!d);

            return {
                data,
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