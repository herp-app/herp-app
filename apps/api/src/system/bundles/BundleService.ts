import type { IBundle } from "./Bundle.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import BundleSchema from "./BundleSchema.js";
import Bundle from "./Bundle.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import { Query } from "mingo";
import { buildQueryParameters, matchesFreeText } from "../utils/query/QueryUtils.js";
import SchemaService from "../schemas/SchemaService.js";
import type { Hid } from "herp-types";
import Filter from "../filters/Filter.js";

/**
 * @file The bundle registry (`<name>/<name>.bundle.yml`): boots and reloads the bundles, answers them
 * by hid, name and filter, and writes a create, an update or a delete as an `ensureBundle` /
 * `removeBundle` migration through its own params builder (a system bundle is never deleted). An
 * update sends the description as null when the build dropped one the bundle held, so a description
 * cleared in the designer leaves the yml.
 */

/**
 * Service singleton to work with bundles
 *
 * @class BundleService
 */
class BundleService {
    private static instance: BundleService;

    private bundles: Array<Bundle> = [];
    
    /**
     * Creates an instance of BundleService.
     * @memberof BundleService
     */
    private constructor() {

    }

    public static getInstance(): BundleService {
        if (!BundleService.instance) {
            BundleService.instance = new BundleService();
        }

        return BundleService.instance;
    }

    /**
     * Rebuild the bundles from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this.bundles], () => this.init());
    }

    public async init() {
            // Load system bundles
            const systemBundles = SystemConfigurationService.getInstance().getConfigurationsByType("bundle");
            for (const configuration of systemBundles) {
                const schema = new BundleSchema();
                schema.protectFields(configuration.protectedFields);
                let newBundle = schema.build(configuration.configuration as IBundle);
                this.bundles.push(newBundle);
            }

            // Load bundles from configurations
            const configurationService = ConfigurationService.getInstance();
            const configBundles = await configurationService.getConfigurationsByType("bundle");
            for (const configuration of configBundles) {
                await setConfiguration<IBundle, BundleSchema, Bundle>(
                    configuration as IBundle,
                    SchemaService.getInstance().getSchema("bundle") as BundleSchema,
                    this.bundles,
                    bundle => bundle.name === (configuration as IBundle).name,
                );
            }
    }

    /**
     * Creates a new bundle
     *
     * @param {IBundle} bundleConfiguration
     * @return {*}  {Promise<Bundle>}
     * @memberof BundleService
     */
    public async createBundle(bundleConfiguration: IBundle): Promise<Bundle> {
        const schema = SchemaService.getInstance().getSchema("bundle");
        const newBundle = schema.build(bundleConfiguration);

        const existingBundleArrayIndex = this.bundles.findIndex(bundle => bundle.name === bundleConfiguration.name);

        if (existingBundleArrayIndex >= 0) {
            throw new Error(`The Bundle ${newBundle.name} can not be created. The bundle already exists.`);
        }

        await MigrationService.getInstance().createAndApplyMigration(
            newBundle.name,
            'api',
            `Create bundle ${newBundle.name}`,
            [{
                action: 'ensureBundle',
                params: {
                    name: newBundle.name,
                    label: newBundle.label,
                    description: newBundle.description,
                    icon: newBundle.values.icon,
                    _hid: newBundle._hid.toString(),
                }
            }],
        );

        this.bundles.push(newBundle);
        return newBundle;
    }

    /**
     * Updates an existing bundle
     *
     * @param {IBundle} bundleConfiguration
     * @return {*}  {Promise<Bundle>}
     * @memberof BundleService
     */
    public async updateBundle(id: string, bundleConfiguration: IBundle): Promise<Bundle> {
        const existingBundleArrayIndex = this.bundles.findIndex(bundle => bundle._hid.toString() === id);

        if (existingBundleArrayIndex < 0) {
            throw new Error(`The Bundle ${bundleConfiguration.name} with the id ${id} does not exist.`);
        }

        const previous = this.bundles[existingBundleArrayIndex].values;
        this.bundles[existingBundleArrayIndex] = this.bundles[existingBundleArrayIndex].schema.build(bundleConfiguration, previous);
        const updatedBundle = this.bundles[existingBundleArrayIndex];

        await MigrationService.getInstance().createAndApplyMigration(
            updatedBundle.name,
            'api',
            `Update bundle ${updatedBundle.name}`,
            [{
                action: 'ensureBundle',
                params: {
                    name: updatedBundle.name,
                    label: updatedBundle.label,
                    // A description the build dropped as cleared travels as null, so the yml loses it.
                    description: updatedBundle.description === undefined && previous.description !== undefined ? null : updatedBundle.description,
                    icon: updatedBundle.values.icon,
                    _hid: updatedBundle._hid.toString(),
                }
            }],
        );

        return updatedBundle;
    }

    /**
     * Deletes a bundle
     *
     * @param {string} id
     * @return {*}  {Promise<void>}
     * @memberof BundleService
     */
    public async deleteBundle(id: string): Promise<void> {
        const existingBundleArrayIndex = this.bundles.findIndex(bundle => bundle._hid.toString() === id);

        if (existingBundleArrayIndex < 0) {
            throw new Error(`The Bundle with the id ${id} does not exist.`);
        }

        const bundle = this.bundles[existingBundleArrayIndex];

        // Prevent deleting system bundle
        const systemBundles = SystemConfigurationService.getInstance().getConfigurationsByType("bundle");
        const isSystem = systemBundles.some(sb => (sb.configuration as IBundle).name === bundle.name);
        if (isSystem) {
            throw new Error(`The system bundle "${bundle.name}" cannot be deleted.`);
        }

        await MigrationService.getInstance().createAndApplyMigration(
            bundle.name,
            'api',
            `Delete bundle ${bundle.name}`,
            [{
                action: 'removeBundle',
                params: {
                    name: bundle.name,
                }
            }],
        );

        this.bundles.splice(existingBundleArrayIndex, 1);
    }


    /**
     * Returns all available bundles
     *
     * @return {*}  {Array<Bundle>}
     * @memberof BundleService
     */
    getBundles(args?: { limit?: number; skip?: number; sort?: IListSort; filter?: Filter; q?: string; }): IListResponse<Bundle> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });

            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            const bundles = this.bundles.filter(b => matchesFreeText(b, args.q));
            let cursor = query.find<Bundle>(bundles);

            const count = query.find(bundles).count();
            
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
            data: this.bundles,
            length: this.bundles.length,
        };
    }

    /**
     * Returns a bundles with a specific id
     *
     * @return {*}  {Array<Bundle>}
     * @memberof BundleService
     */
    getBundleById(id: string | Hid<"Bundle">): Bundle {
        return this.bundles.find(bundle => bundle._hid.toString() === id.toString());
    }

    /**
     * Returns a bundles by a specific name
     *
     * @return {*}  {Array<Bundle>}
     * @memberof BundleService
     */
    getBundleByName(name: string): Bundle {
        return this.bundles.find(bundle => bundle.name === name);
    }
}

export default BundleService;
