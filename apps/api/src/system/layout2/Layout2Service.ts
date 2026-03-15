import type { ILayout2 } from "./Layout2.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import Layout2Schema from "./Layout2Schema.js";
import Layout2 from "./Layout2.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import Filter from "../filters/Filter.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";

/**
 * Service singleton to work with layout2
 *
 * @class Layout2Service
 */
class Layout2Service {
    private static instance: Layout2Service;

    private _layouts: Array<Layout2> = [];

    public static getInstance(): Layout2Service {
        if (!Layout2Service.instance) {
            Layout2Service.instance = new Layout2Service();
        }

        return Layout2Service.instance;
    }

    private constructor() {}

    public async init() {
        // Load system layout2 configurations
        const systemLayouts = SystemConfigurationService.getInstance().getConfigurationsByType("layout2");
        for (const configuration of systemLayouts) {
            const schema = new Layout2Schema();
            schema.protectFields(configuration.protectedFields);
            let newLayout = schema.build(configuration.configuration as ILayout2);
            this._layouts.push(newLayout);
        }

        // Load layout2 from configurations
        const configurationService = ConfigurationService.getInstance();
        const configLayouts = await configurationService.getConfigurationsByType("layout2");

        // Use a single shared schema — its internal _cachedRootSchema grows
        // additively as new data shapes are seen, avoiding per-layout clone+load.
        const sharedSchema = new Layout2Schema();

        for (const configuration of configLayouts) {
            setConfiguration<ILayout2, Layout2Schema, Layout2>(
                configuration as ILayout2,
                sharedSchema,
                this._layouts,
                layout => layout.name === (configuration as any).name && layout.bundle.toString() === (configuration as any).bundle
            );
        }
    }

    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) throw new Error(`Bundle "${bundleHid}" not found`);
        return bundle.name;
    }

    /**
     * Creates a new layout2
     */
    public async createLayout(layoutConfiguration: ILayout2): Promise<Layout2> {
        const schema = new Layout2Schema();
        const newLayout = schema.build(layoutConfiguration);

        const existingIndex = this._layouts.findIndex(
            layout => layout.name === layoutConfiguration.name && layout.bundle.toString() === layoutConfiguration.bundle
        );

        if (existingIndex >= 0) {
            throw new Error(`The Layout2 ${newLayout.name} can not be created. The layout already exists.`);
        }

        this._layouts.push(newLayout);

        const values = newLayout.values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName,
            'layout2-designer',
            `Create layout2 ${values.name}`,
            [{ action: 'ensureLayout2', params: {
                _hid: values._hid.toString(),
                name: values.name,
                bundle: bundleName,
                bundleHid: values.bundle.toString(),
                label: values.label,
                root: values.root,
            }}],
        );

        return newLayout;
    }

    /**
     * Updates an existing layout2
     */
    public async updateLayout(id: string, layoutConfiguration: ILayout2): Promise<Layout2> {
        const existingIndex = this._layouts.findIndex(layout => layout._hid.toString() === id);

        if (existingIndex < 0) {
            throw new Error(`The Layout2 ${layoutConfiguration.name} with the id ${id} does not exist.`);
        }

        this._layouts[existingIndex] = this._layouts[existingIndex].schema.build(layoutConfiguration, this._layouts[existingIndex].values);
        const updatedLayout = this._layouts[existingIndex];

        const values = updatedLayout.values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName,
            'layout2-designer',
            `Update layout2 ${values.name}`,
            [{ action: 'ensureLayout2', params: {
                _hid: values._hid.toString(),
                name: values.name,
                bundle: bundleName,
                bundleHid: values.bundle.toString(),
                label: values.label,
                root: values.root,
            }}],
        );

        return updatedLayout;
    }

    /**
     * Returns a layout2 with a specific id
     */
    getLayoutById(id: string): Layout2 {
        return this._layouts.find(layout => layout._hid.toString() === id);
    }

    /**
     * Returns all available layout2 instances
     */
    getLayouts(args?: { limit?: number; skip?: number; sort?: IListSort; filter?: Filter; }): IListResponse<Layout2> {
        if (args) {
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : { fields: {}, _hid: "" };
            let query = new Query(filter.fields);
            let cursor = query.find(this._layouts);
            const count = query.find(this._layouts).count();

            const list = cursor.all() as Array<Layout2>;

            return {
                data: list,
                length: count,
            };
        }

        return {
            data: this._layouts,
            length: this._layouts.length,
        };
    }
}

// Singleton export
export default Layout2Service;
