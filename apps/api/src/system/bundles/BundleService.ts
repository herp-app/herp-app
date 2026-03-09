import type { IBundle } from "./Bundle.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import BundleSchema from "./BundleSchema.js";
import Bundle from "./Bundle.js";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import MigrationService from "../migrations/MigrationService.js";
import _ from 'lodash';
import { consoleLog } from "../utils/helper.js";
import { Query } from "mingo";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import SchemaService from "../schemas/SchemaService.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import Filter from "../filters/Filter.js";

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
                this._setBundle(configuration as IBundle);
            }
    }



    /**
     * Creates or updates a bundle with given data depending if the bundle exists already or not.
     *
     * @param {IBundle} bundleConfiguration
     * @return {*}  {Bundle}
     * @memberof BundleService
     */
    private _setBundle(configuration: IBundle): Bundle {
        let saveBack: boolean = false; // at the and if saveBack is true the configuration will be updating on the filesystem
        let bundleConfiguration = configuration;
        const schema = SchemaService.getInstance().getSchema("bundle");

        // validate data with the bundle schema
        try {
            const newBundle = schema.build(bundleConfiguration);

            // if the schema manipulates the data e.g. missing _hid then we have to save it back to configuration files.
            if (!_.isEqual(configuration, newBundle.values)) {
                bundleConfiguration = newBundle.values;
                saveBack = true;
            }

            // fetch existing entries by unique parameters
            const existingBundleArrayIndex = this.bundles.findIndex(bundle => bundle.name === bundleConfiguration.name); // name property has to be unique

            if (existingBundleArrayIndex >= 0) {
                this.bundles[existingBundleArrayIndex] = this.bundles[existingBundleArrayIndex].schema.build(bundleConfiguration, this.bundles[existingBundleArrayIndex].values);
                if (saveBack) {
                    ConfigurationDAO.getInstance().set(this.bundles[existingBundleArrayIndex].values);
                }
                return this.bundles[existingBundleArrayIndex];
            } else {
                this.bundles.push(newBundle);
                if (saveBack) {
                    ConfigurationDAO.getInstance().set(newBundle.values);
                }
                return newBundle;
            }

        } catch (e) {
            consoleLog(`The configuration ${bundleConfiguration.name} is not valid`, e);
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

        this.bundles[existingBundleArrayIndex] = this.bundles[existingBundleArrayIndex].schema.build(bundleConfiguration, this.bundles[existingBundleArrayIndex].values);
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
                    description: updatedBundle.description,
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
    getBundles(args?: { limit?: number; skip?: number; sort?: IListSort; filter?: Filter,  }): IListResponse<Bundle> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });

            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            let cursor = query.find<Bundle>(this.bundles);

            const count = query.find(this.bundles).count();
            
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
    getBundleById(id: string | ReferenceValue<"Bundle">): Bundle {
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
