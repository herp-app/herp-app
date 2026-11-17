import type { IDashboard } from "./Dashboard.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Dashboard from "./Dashboard.js";
import DashboardSchema from "./DashboardSchema.js";
import SchemaService from "../schemas/SchemaService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";
import { Query } from "mingo";
import Filter from "../filters/Filter.js";

/**
 * @file The dashboard registry (`*.dashboard.yml`): boots and reloads the documents, answers them
 * by hid and filter, and writes a create or an update as an `ensureDashboard` migration, its params
 * built from Dashboard's registered descriptor (dashboard.configType.ts); an update hands it the
 * values before, so a description cleared in the designer leaves the yml.
 */

class DashboardService {
    private static instance: DashboardService;

    private _dashboards: Array<Dashboard> = [];

    public static getInstance(): DashboardService {
        if (!DashboardService.instance) {
            DashboardService.instance = new DashboardService();
        }

        return DashboardService.instance;
    }

    private constructor() {}

    /**
     * Rebuild the dashboards from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this._dashboards], () => this.init());
    }

    public async init() {
        // Load system dashboards
        const systemDashboards = SystemConfigurationService.getInstance().getConfigurationsByType("dashboard");
        for (const configuration of systemDashboards) {
            const schema = new DashboardSchema();
            schema.protectFields(configuration.protectedFields);
            let newDashboard = schema.build(configuration.configuration as IDashboard);
            this._dashboards.push(newDashboard);
        }

        // Load dashboards from configurations
        const configurationService = ConfigurationService.getInstance();
        const configDashboards = await configurationService.getConfigurationsByType("dashboard");
        for (const configuration of configDashboards) {
            await setConfiguration<IDashboard, DashboardSchema, Dashboard>(configuration as IDashboard, new DashboardSchema(), this._dashboards, dashboard => dashboard.name === configuration.name && dashboard.bundle.toString() === configuration.bundle);
        }
    }

    /**
     * Resolves a bundle HID to the bundle's name for migration operations.
     */
    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) { throw new Error(`Bundle "${bundleHid}" not found`); }
        return bundle.name;
    }


    public async createDashboard(dashboardConfiguration: IDashboard, source: string = 'system'): Promise<Dashboard> {
        const schema = SchemaService.getInstance().getSchema("dashboard");
        const newDashboard = schema.build(dashboardConfiguration);

        const existingDashboardArrayIndex = this._dashboards.findIndex(dashboard => dashboard.name === dashboardConfiguration.name && dashboard.bundle.toString() === dashboardConfiguration.bundle); // name property has to be unique

        if (existingDashboardArrayIndex < 0) {
            this._dashboards.push(newDashboard);
            const values = newDashboard.values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                source,
                `Create dashboard ${values.name}`,
                [{ action: 'ensureDashboard', params: ConfigTypeRegistry.getInstance().toParams('dashboard', values, bundleName) }],
            );
            return newDashboard;
        } else {
            throw new Error(`The Dashboard ${newDashboard.name} can not be created. The dashboard already exists.`);
        }
    }


    public async updateDashboard(id: string, dashboardConfiguration: IDashboard, source: string = 'system'): Promise<Dashboard> {

        const existingDashboardArrayIndex = this._dashboards.findIndex(dashboard => dashboard._hid.toString() === id);

        if (existingDashboardArrayIndex >= 0) {
            const previous = this._dashboards[existingDashboardArrayIndex].values;
            this._dashboards[existingDashboardArrayIndex] = this._dashboards[existingDashboardArrayIndex].schema.build(dashboardConfiguration, previous);
            const values = this._dashboards[existingDashboardArrayIndex].values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                source,
                `Update dashboard ${values.name}`,
                // A description the build dropped as cleared travels as null, so the yml loses it.
                [{ action: 'ensureDashboard', params: ConfigTypeRegistry.getInstance().toParams('dashboard', values, bundleName, previous) }],
            );
            return this._dashboards[existingDashboardArrayIndex];
        } else {
            throw new Error(`The Dashboard ${dashboardConfiguration.name} with the id ${id} does not exist.`);
        }
    }


    getDashboardById(id: string): Dashboard {
        return this._dashboards.find(dashboard => dashboard._hid.toString() === id);
    }


    getDashboards(args?: { limit?: number; skip?: number; sort?: IListSort; filter?: Filter; }): IListResponse<Dashboard> {
        if (args) {
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);

            // Same ReferenceValue serialization pattern as DisplayService.getDisplays — query against raw values so $eq compares against strings.
            const dashboardsRaw = this._dashboards.map(d => d.cloneValues()) as IDashboard[];
            let cursor = query.find<IDashboard>(dashboardsRaw);
            const count = query.find(dashboardsRaw).count();

            cursor.sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit);

            const list = cursor.all() as IDashboard[];

            const data = list
                .map(item => this._dashboards.find(d => d._hid.toString() === item._hid?.toString()))
                .filter((d): d is Dashboard => !!d);

            return {
                data,
                length: count,
            };
        }

        return {
            data: this._dashboards,
            length: this._dashboards.length,
        };
    }
}

export default DashboardService;
