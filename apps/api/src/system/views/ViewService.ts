import type { IView } from "./View.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import View from "./View.js";
import ViewSchema from "./ViewSchema.js";
import SchemaService from "../schemas/SchemaService.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import Filter from "../filters/Filter.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";

/**
 * @file The view registry (`*.view.yml`): boots and reloads the documents, answers them by hid and
 * filter, and writes a create or an update as an `ensureView` migration through its own params
 * builders (view.configType.ts says why they stay hand-written). An update sends the description as
 * null when the build dropped one the view held, so a description cleared in the designer leaves
 * the yml.
 */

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

    /**
     * Rebuild the views from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this._views], () => this.init());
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
            await setConfiguration<IView, ViewSchema, View>(
                configuration as IView,
                SchemaService.getInstance().getSchema("view") as ViewSchema,
                this._views,
                view => view.name === (configuration as IView).name && view.bundle.toString() === (configuration as IView).bundle.toString(),
            );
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

            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            const query = new Query(filter.fields);

            // _values now holds primitive hid strings — mingo's `$eq`
            // matches directly, no JSON roundtrip needed.
            const docs = this._views.map(v => v.values);
            const count = query.find(docs).count();

            // Hid-keyed map preserves the cursor's sort order
            // (the previous `intersectionWith` lost it).
            const byHid = new Map<string, View>();
            for (const v of this._views) { byHid.set(v._hid.toString(), v); }

            const sorted = query.find<IView>(docs)
                .sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit)
                .all();

            const data: View[] = [];
            for (const raw of sorted) {
                if (!raw?._hid) { continue; }
                const v = byHid.get(String(raw._hid));
                if (v) { data.push(v); }
            }

            return { data, length: count };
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
    /**
     * Resolves a bundle HID to the bundle's name for migration operations.
     */
    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) { throw new Error(`Bundle "${bundleHid}" not found`); }
        return bundle.name;
    }


    public async createView(viewConfiguration: IView, source: string = 'system'): Promise<View> {
        const schema = SchemaService.getInstance().getSchema("view");
        const newView = schema.build(viewConfiguration);

        const existingViewArrayIndex = this._views.findIndex(view => view.name === viewConfiguration.name && view.bundle.toString() === viewConfiguration.bundle.toString()); // name property has to be unique

        if (existingViewArrayIndex < 0) {
            this._views.push(newView);
            const values = newView.values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                source,
                `Create view ${values.name}`,
                [{ action: 'ensureView', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    description: values.description,
                    entity: values.entity?.toString(),
                }}],
            );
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
    public async updateView(id: string, viewConfiguration: IView, source: string = 'system'): Promise<View> {

        const existingViewArrayIndex = this._views.findIndex(view => view._hid.toString() === id); // name property has to be unique

        if (existingViewArrayIndex >= 0) {
            const previous = this._views[existingViewArrayIndex].values;
            this._views[existingViewArrayIndex] = this._views[existingViewArrayIndex].schema.build(viewConfiguration, previous);
            const values = this._views[existingViewArrayIndex].values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                source,
                `Update view ${values.name}`,
                [{ action: 'ensureView', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    // A description the build dropped as cleared travels as null, so the yml loses it.
                    description: values.description === undefined && previous.description !== undefined ? null : values.description,
                    entity: values.entity?.toString(),
                    // The structural fields — without these the columns,
                    // viewType variant and toolbar actions never reach
                    // the yml even though the in-memory view picks them up.
                    viewType: values.viewType,
                    actions: values.actions?.map(a => a?.toString()),
                    defaultFilter: values.defaultFilter,
                    defaultSort: values.defaultSort,
                    defaultLimit: values.defaultLimit,
                    predefinedFilters: values.predefinedFilters,
                    defaultFieldDesign: values.defaultFieldDesign,
                }}],
            );
            return this._views[existingViewArrayIndex];
        } else {
            throw new Error(`The View ${viewConfiguration.name} with the id ${id} does not exist.`);
        }
    }
}

export default ViewService;