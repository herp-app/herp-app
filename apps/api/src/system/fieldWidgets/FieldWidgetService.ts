import type { IFieldWidget } from "./FieldWidget.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import FieldWidget from "./FieldWidget.js";
import FieldWidgetSchema from "./FieldWidgetSchema.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import SchemaService from "../schemas/SchemaService.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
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

    /**
     * Rebuild the field widgets from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this._widgets], () => this.init());
    }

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
            await setConfiguration<IFieldWidget, FieldWidgetSchema, FieldWidget>(configuration as IFieldWidget, new FieldWidgetSchema(), this._widgets, widget => widget.name === configuration.name && widget.bundle.toString() === configuration.bundle);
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
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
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
    /**
     * Resolves a bundle HID to the bundle's name for migration operations.
     */
    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) throw new Error(`Bundle "${bundleHid}" not found`);
        return bundle.name;
    }


    public async createFieldWidget(fieldWidgetConfiguration: IFieldWidget, source: string = 'system'): Promise<FieldWidget> {
        const schema = SchemaService.getInstance().getSchema("fieldWidget");
        const newFieldWidget = schema.build(fieldWidgetConfiguration);

        // name+bundle uniquely identify a fieldWidget. Both sides of the
        // comparison need `.toString()` because `schema.build()` converts the
        // bundle reference into a ReferenceValue object — the previous
        // asymmetric check (`existing.toString() === incoming`) silently
        // failed against an object on the right-hand side, so every POST
        // looked like a fresh create even when the widget already existed
        // on disk. That spawned a new hid per save while `ensureFieldWidget`
        // keeps the file's original `_hid`, leaving variant[] references
        // dangling at hids that never get persisted.
        const bundleHidIncoming = String(fieldWidgetConfiguration.bundle ?? '');
        const existingFieldWidgetArrayIndex = this._widgets.findIndex(fieldWidget =>
            fieldWidget.name === fieldWidgetConfiguration.name
            && fieldWidget.bundle.toString() === bundleHidIncoming,
        );

        if (existingFieldWidgetArrayIndex >= 0) {
            // Idempotent create-or-update on name+bundle. The frontend's
            // per-placement / per-variant chooser doesn't track an existing
            // widget hid (the variant field has no `defaultDisplayWidget` to
            // anchor to) and naturally POSTs the same name every pick.
            // Throwing here strands those calls; updating the existing
            // record keeps the file's `_hid` stable and lets the response
            // carry that real hid back so the caller stores a reference
            // that actually resolves on the next load.
            const existing = this._widgets[existingFieldWidgetArrayIndex];
            return this.updateFieldWidget(existing._hid.toString(), fieldWidgetConfiguration, source);
        }

        this._widgets.push(newFieldWidget);
        const values = newFieldWidget.values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName,
            source,
            `Create fieldWidget ${values.name}`,
            [{ action: 'ensureFieldWidget', params: {
                _hid: values._hid.toString(),
                name: values.name,
                bundle: bundleName,
                bundleHid: values.bundle.toString(),
                label: values.label,
                description: values.description,
                widgetType: values.widgetType?.toString(),
                forField: values.forField?.toString(),
                configuration: values.configuration,
            }}],
        );
        return newFieldWidget;
    }


    /**
     * Updates an existing fieldWidget
     *
     * @param {IFieldWidget} fieldWidgetConfiguration
     * @return {*}  {Promise<FieldWidget>}
     * @memberof FieldWidgetService
     */
    public async updateFieldWidget(id: string, fieldWidgetConfiguration: IFieldWidget, source: string = 'system'): Promise<FieldWidget> {

        const existingFieldWidgetArrayIndex = this._widgets.findIndex(fieldWidget => fieldWidget._hid.toString() === id); // name property has to be unique

        if (existingFieldWidgetArrayIndex >= 0) {
            this._widgets[existingFieldWidgetArrayIndex] = this._widgets[existingFieldWidgetArrayIndex].schema.build(fieldWidgetConfiguration, this._widgets[existingFieldWidgetArrayIndex].values);
            const values = this._widgets[existingFieldWidgetArrayIndex].values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                source,
                `Update fieldWidget ${values.name}`,
                [{ action: 'ensureFieldWidget', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    description: values.description,
                    widgetType: values.widgetType?.toString(),
                    forField: values.forField?.toString(),
                    configuration: values.configuration,
                }}],
            );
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
    public async deleteFieldWidget(id: string, source: string = 'system'): Promise<void> {
        const existingFieldWidgetArrayIndex = this._widgets.findIndex(fieldWidget => fieldWidget._hid.toString() === id);

        if (existingFieldWidgetArrayIndex >= 0) {
            const widget = this._widgets[existingFieldWidgetArrayIndex];
            const values = widget.values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                source,
                `Delete fieldWidget ${values.name}`,
                [{ action: 'removeFieldWidget', params: { name: values.name, bundle: bundleName, bundleHid: values.bundle.toString() } }],
            );
            this._widgets.splice(existingFieldWidgetArrayIndex, 1);
        } else {
            throw new Error(`The FieldWidget with the id ${id} does not exist.`);
        }
    }

}

// Singleton export
export default FieldWidgetService;