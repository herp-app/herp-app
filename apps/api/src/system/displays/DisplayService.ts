import type { IDisplay } from "./Display.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Display from "./Display.js";
import DisplaySchema from "./DisplaySchema.js";
import SchemaService from "../schemas/SchemaService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import Filter from "../filters/Filter.js";
import { hidOf } from "../utils/helper.js";

/**
 * @file Registry of Displays: loads system and configured displays, creates/updates them through
 * MigrationService, and answers lookups (by id, filtered lists, an entity's default display).
 */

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

    /**
     * Rebuild the displays from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this._displays], () => this.init());
    }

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
                    headerTitle: values.headerTitle,
                    defaultFieldDesign: values.defaultFieldDesign ?? null,
                    defaultLabelPlacement: values.defaultLabelPlacement ?? null,
                    hideEmptyFields: values.hideEmptyFields === true ? true : null,
                    entity: values.entity?.toString(),
                    layouts: values.layouts,
                    actions: values.actions?.map(a => a?.toString()),
                    contextSchema: values.contextSchema,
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
                    headerTitle: values.headerTitle,
                    defaultFieldDesign: values.defaultFieldDesign ?? null,
                    defaultLabelPlacement: values.defaultLabelPlacement ?? null,
                    hideEmptyFields: values.hideEmptyFields === true ? true : null,
                    entity: values.entity?.toString(),
                    layouts: values.layouts,
                    actions: values.actions?.map(a => a?.toString()),
                    contextSchema: values.contextSchema,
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
     * The display a record of an entity opens in: the entity's `defaultDisplay` when it exists,
     * else the first display bound to the entity; undefined when the entity has none. Mirrors the
     * web's `resolveDefaultDisplayHid`.
     */
    getDefaultDisplayForEntity(entity: { _hid: unknown; values: { defaultDisplay?: unknown } }): Display | undefined {
        const explicit = hidOf(entity.values.defaultDisplay);
        const configured = explicit ? this.getDisplayById(explicit) : undefined;
        if (configured) return configured;
        const entityHid = hidOf(entity._hid);
        return this._displays.find(display => display.entity.toString() === entityHid);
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
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            const query = new Query(filter.fields);

            // _values now holds primitive hid strings — mingo's `$eq`
            // matches directly, no JSON roundtrip needed.
            const docs = this._displays.map(d => d.values);
            const count = query.find(docs).count();

            const byHid = new Map<string, Display>();
            for (const d of this._displays) byHid.set(d._hid.toString(), d);

            const sorted = query.find<IDisplay>(docs)
                .sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit)
                .all() as IDisplay[];

            const data: Display[] = [];
            for (const raw of sorted) {
                if (!raw?._hid) continue;
                const d = byHid.get(String(raw._hid));
                if (d) data.push(d);
            }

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