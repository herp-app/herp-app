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
import _ from "lodash";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import { requirementProblems } from "../features/requirements.js";

/**
 * @file The bundle registry (`<name>/<name>.bundle.yml`): boots and reloads the bundles, answers them
 * by hid, name and filter, and writes a create, an update or a delete as an `ensureBundle` /
 * `removeBundle` migration through its own params builder (a system bundle is never deleted). An
 * update sends the description as null when the build dropped one the bundle held, so a description
 * cleared in the designer leaves the yml.
 *
 * `requires` (what the core of a bundle needs) is maintained by hand in the yml. A save leaves it
 * alone: a create and an update build without the key, so a new bundle has no list and an update
 * keeps the stored one, in the registry and in the yml.
 *
 * A bundle with a broken `requires` list in its yml still loads, without the list: a typo in a hid
 * copied by hand must not take the contents of a whole bundle away. The load writes one entry to the
 * system log that names the bundle and every problem of the list. It writes no file back for such a
 * bundle, so the yml keeps the list as the admin wrote it. A write that is due for another reason (a
 * generated hid, a key the schema drops) waits until the list is repaired, and the entry says so.
 * The list is back with the next boot or reload after the repair.
 *
 * A bundle whose document does not build for another reason, like a missing label, is logged and
 * left out of the registry, and its yml stays as it is.
 */

/**
 * A copy of the configuration without `requires`. A save builds from it, because only the yml sets
 * the list. The load of a bundle with a broken list builds from it too.
 */
export function withoutRequires<T extends Partial<IBundle>>(bundleConfiguration: T): T {
    const configuration = { ...bundleConfiguration };
    delete configuration.requires;
    return configuration;
}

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
        for (const document of configBundles) {
            const configuration = document as IBundle;
            const schema = SchemaService.getInstance().getSchema("bundle") as BundleSchema;
            // The check the schema runs on the list. A bundle without a hid yet cannot name itself.
            const problems = requirementProblems(configuration.requires, configuration._hid ? { bundle: String(configuration._hid) } : undefined);
            const withoutList = problems.length ? await this.builtWithoutRequires(configuration, schema) : undefined;
            const loaded = await setConfiguration<IBundle, BundleSchema, Bundle>(
                withoutList?.document ?? configuration,
                schema,
                this.bundles,
                bundle => bundle.name === configuration.name,
            );
            // A document that does not build for another reason is not loaded. setConfiguration logged that.
            if (withoutList && loaded) {
                this.reportBrokenRequires(loaded, problems, withoutList.writeWaits);
            }
        }
    }

    /**
     * The document a bundle with a broken `requires` list loads from: without the list, and built
     * the way a load builds what it writes back. setConfiguration writes a file back when the build
     * changes the document, and that write would store the bundle without its list. A document
     * that is built already has nothing left to change, so no file is written.
     *
     * @returns the document, and whether a write of the yml waits for the repair of the list
     */
    private async builtWithoutRequires(configuration: IBundle, schema: BundleSchema): Promise<{ document: IBundle; writeWaits: boolean }> {
        const document = withoutRequires(configuration);
        try {
            const built = (await schema.buildPrepared(document, undefined, { applyDefaults: false })).values as IBundle;
            return { document: built, writeWaits: !_.isEqual(document, built) };
        } catch {
            // It does not build for another reason. setConfiguration gets it as it is and logs that.
            return { document, writeWaits: false };
        }
    }

    /** Tells the admin that a bundle was loaded without its `requires` list, and what is wrong with the list. */
    private reportBrokenRequires(bundle: Bundle, problems: Array<string>, writeWaits: boolean): void {
        SystemLogMessageService.getInstance().log({
            message: `Bundle "${bundle.name}" is loaded without its requires list, because the list in its yml is broken: ${problems.join("; ")}. `
                + `Repair the list in the yml, the next boot or reload takes it.`
                + (writeWaits ? ` The yml is not written back until then: a missing _hid is not added and a key the schema drops is not removed. `
                    + `A bundle without a stored _hid can get another hid with the next load.` : ""),
            variant: "error",
            source: "server",
            category: "administration",
        });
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
        const newBundle = schema.build(withoutRequires(bundleConfiguration));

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
        // Built without `requires`, so the update build keeps the stored list.
        this.bundles[existingBundleArrayIndex] = this.bundles[existingBundleArrayIndex].schema.build(withoutRequires(bundleConfiguration), previous);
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
