import type { ILayout } from "./Layout.js";
import type { ILayoutEmbedded } from "./embedded/LayoutEmbedded.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import LayoutSchema from "./LayoutSchema.js";
import Layout from "./Layout.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import LayoutEmbedded from "./embedded/LayoutEmbedded.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import LayoutEmbeddedSchema from "./embedded/LayoutEmbeddedSchema.js";
import Filter from "../filters/Filter.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";

/**
 * @file Registry of layouts and embedded layouts: loads the system layouts and the configured
 * layouts and embedded layouts, creates/updates layouts through MigrationService (system layouts are
 * read-only), and answers lookups (by id, filtered lists). The `ensureLayout` params of a create and
 * an update are built from Layout's registered descriptor (layout.configType.ts).
 */

/**
 * Service singleton to work with layouts
 *
 * @class LayoutService
 */
class LayoutService {
    private static instance: LayoutService;

    private _layouts: Array<Layout> = [];
    private _embedded: Array<LayoutEmbedded> = [];

    public static getInstance(): LayoutService {
        if (!LayoutService.instance) {
            LayoutService.instance = new LayoutService();
        }

        return LayoutService.instance;
    }

    private constructor() {}

    /**
     * Rebuild the layouts and embedded layouts from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this._layouts, this._embedded], () => this.init());
    }

    public async init() {
        // Load system layouts
        const systemLayouts = SystemConfigurationService.getInstance().getConfigurationsByType("layout");
        for (const configuration of systemLayouts) {
            const schema = new LayoutSchema();
            schema.protectFields(configuration.protectedFields);
            let newLayout = schema.build(configuration.configuration as ILayout);
            this._layouts.push(newLayout);
        }

        // Load layouts from configurations
        const configurationService = ConfigurationService.getInstance();
        const configLayouts = await configurationService.getConfigurationsByType("layout");
        for (const configuration of configLayouts) {
            await setConfiguration<ILayout, LayoutSchema, Layout>(configuration as ILayout, new LayoutSchema(), this._layouts, layout => layout.name === configuration.name && layout.bundle.toString() === configuration.bundle);
        }


        // Load layoutEmbedded from configurations
        const configLayoutEmbedded = await configurationService.getConfigurationsByType("layoutEmbedded");
        for (const configuration of configLayoutEmbedded) {
            await setConfiguration<ILayoutEmbedded, LayoutEmbeddedSchema, LayoutEmbedded>(configuration as ILayoutEmbedded, new LayoutEmbeddedSchema(), this._embedded, embedded => embedded.name === configuration.name && embedded.bundle.toString() === configuration.bundle);
        }
    }


    /**
     * Creates a new layout
     *
     * @param {ILayout} layoutConfiguration
     * @return {*}  {Promise<Layout>}
     * @memberof LayoutService
     */
    /**
     * Resolves a bundle HID to the bundle's name for migration operations.
     */
    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) { throw new Error(`Bundle "${bundleHid}" not found`); }
        return bundle.name;
    }


    /**
     * Returns true if a layout belongs to the system bundle and must not be modified.
     */
    private _isSystemLayout(layout: Layout | ILayout): boolean {
        const bundle = ('bundle' in layout && typeof layout.bundle === 'string')
            ? layout.bundle
            : layout.bundle?.toString();
        return bundle === 'Bundle.60225c7f7b6d3248e45a5f00' && !!(layout as any).template;
    }

    public async createLayout(layoutConfiguration: ILayout, source: string = 'system'): Promise<Layout> {
        if (this._isSystemLayout(layoutConfiguration)) {
            throw new Error(`Cannot create a layout with the system bundle. System layouts are read-only.`);
        }

        const schema = new LayoutSchema();
        const newLayout = schema.build(layoutConfiguration);

        const existingLayoutArrayIndex = this._layouts.findIndex(layout => layout.name === layoutConfiguration.name && layout.bundle.toString() === layoutConfiguration.bundle); // name property has to be unique

        if (existingLayoutArrayIndex >= 0) {
            throw new Error(`The Layout ${newLayout.name} can not be created. The layout already exists.`);
        }

        this._layouts.push(newLayout);
        const values = newLayout.values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName,
            source,
            `Create layout ${values.name}`,
            [{ action: 'ensureLayout', params: ConfigTypeRegistry.getInstance().toParams('layout', values, bundleName) }],
        );
        return newLayout;
    }


    /**
     * Updates an existing layout
     *
     * @param {ILayout} layoutConfiguration
     * @return {*}  {Promise<Layout>}
     * @memberof LayoutService
     */
    public async updateLayout(id: string, layoutConfiguration: ILayout, source: string = 'system'): Promise<Layout> {
        const existingLayoutArrayIndex = this._layouts.findIndex(layout => layout._hid.toString() === id); // name property has to be unique

        if (existingLayoutArrayIndex < 0) {
            throw new Error(`The Layout ${layoutConfiguration.name} with the id ${id} does not exist.`);
        }

        if (this._isSystemLayout(this._layouts[existingLayoutArrayIndex].values)) {
            throw new Error(`Cannot update system layout "${this._layouts[existingLayoutArrayIndex].name}". System layouts are read-only.`);
        }

        const previous = this._layouts[existingLayoutArrayIndex].values;
        this._layouts[existingLayoutArrayIndex] = this._layouts[existingLayoutArrayIndex].schema.build(layoutConfiguration, previous);
        const values = this._layouts[existingLayoutArrayIndex].values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName,
            source,
            `Update layout ${values.name}`,
            // A key the build dropped as cleared travels as null, so the yml loses it.
            [{ action: 'ensureLayout', params: ConfigTypeRegistry.getInstance().toParams('layout', values, bundleName, previous) }],
        );
        return this._layouts[existingLayoutArrayIndex];
    }



    /**
     * Returns a layouts with a specific id
     *
     * @return {*}  {Array<Layout>}
     * @memberof LayoutService
     */
    getLayoutById(id: string, args?: { }): Layout {
        return this._layouts.find(layout => layout._hid.toString() === id);
    }



    /**
     * Returns all available layouts
     *
     * @return {*}  {Array<Layout>}
     * @memberof LayoutService
     */
    getLayouts(args?: { limit?: number; skip?: number; sort?: IListSort;  filter?: Filter; }): IListResponse<Layout> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            let cursor = query.find(this._layouts);
            const count = query.find(this._layouts).count();

            const list = cursor.all() as Array<Layout>;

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


    /**
     * Returns a LayoutEmbedded with a specific id
     *
     * @return {*}  {Array<Layout>}
     * @memberof LayoutService
     */
    getLayoutEmbeddedById(id: string): LayoutEmbedded {
        return this._embedded.find(embedded => embedded._hid.toString() === id);
    }


    /**
     * Returns all available layoutEmbedded
     *
     * @return {*}  {Array<Layout>}
     * @memberof LayoutService
     */
    getLayoutEmbedded(args?: { limit?: number; skip?: number; sort?: IListSort;  filter?: Filter; }): IListResponse<LayoutEmbedded> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            let cursor = query.find(this._embedded);
            const count = query.find(this._embedded).count();

            const list = cursor.all() as Array<LayoutEmbedded>;

            return {
                data: list,
                length: count,
            };
        }

        return {
            data: this._embedded,
            length: this._embedded.length,
        };
    }
}

// Singleton export
export default LayoutService;