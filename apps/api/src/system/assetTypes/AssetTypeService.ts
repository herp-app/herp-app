import type { IAssetType } from "./AssetType.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import AssetType from "./AssetType.js";
import AssetTypeSchema from "./AssetTypeSchema.js";
import SchemaService from "../schemas/SchemaService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import type { IMigrationOperationParams } from "herp-types";
import BundleService from "../bundles/BundleService.js";
import { buildQueryParameters, matchesFreeText } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import Filter from "../filters/Filter.js";

/**
 * @file The asset type registry (`*.assetType.yml`, beside the system Image and Document types):
 * boots and reloads the documents, answers them by hid and filter, and writes a create, an update or
 * a remove as an `ensureAssetType` / `removeAssetType` migration through its own params builder
 * (assetType.configType.ts says why it stays hand-written). An update sends the description as null
 * when the build dropped one the asset type held, so a description cleared in the designer leaves
 * the yml.
 */

/**
 * Registry of AssetType configurations (see AssetType.ts). Same lifecycle as
 * the other config services: loaded from yml at bootstrap, written back only
 * through MigrationService (`ensureAssetType` / `removeAssetType`).
 */
class AssetTypeService {
    private static instance: AssetTypeService;

    private _assetTypes: Array<AssetType> = [];

    public static getInstance(): AssetTypeService {
        if (!AssetTypeService.instance) {
            AssetTypeService.instance = new AssetTypeService();
        }

        return AssetTypeService.instance;
    }

    private constructor() {}

    /**
     * Rebuild the asset types from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this._assetTypes], () => this.init());
    }

    public async init() {
        // Load system asset types
        const systemAssetTypes = SystemConfigurationService.getInstance().getConfigurationsByType("assetType");
        for (const configuration of systemAssetTypes) {
            const schema = new AssetTypeSchema();
            schema.protectFields(configuration.protectedFields);
            const newAssetType = schema.build(configuration.configuration as IAssetType);
            this._assetTypes.push(newAssetType);
        }

        // Load asset types from configurations. A yml carrying the SAME _hid
        // as a system asset type (Image/Document) overrides/extends it —
        // that's the supported customisation path; name+bundle stays the
        // fallback match for regular author-defined types.
        const configurationService = ConfigurationService.getInstance();
        const configAssetTypes = await configurationService.getConfigurationsByType("assetType");
        for (const configuration of configAssetTypes) {
            await setConfiguration<IAssetType, AssetTypeSchema, AssetType>(
                configuration as IAssetType,
                new AssetTypeSchema(),
                this._assetTypes,
                (assetType) =>
                    assetType._hid.toString() === String(configuration._hid)
                    || (assetType.name === configuration.name && assetType.bundle.toString() === configuration.bundle),
            );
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

    /** @param previous the values before, on an update: a description the build dropped as cleared travels as null, so the yml loses it. */
    private _migrationParams(values: IAssetType, bundleName: string, previous?: IAssetType): IMigrationOperationParams {
        return {
            _hid: values._hid.toString(),
            name: values.name,
            bundle: bundleName,
            bundleHid: values.bundle.toString(),
            label: values.label,
            description: values.description === undefined && previous?.description !== undefined ? null : values.description,
            allowed: values.allowed,
            fields: values.fields,
            viewer: values.viewer,
            previewService: values.previewService,
            constraints: values.constraints,
            versioning: values.versioning,
        } as IMigrationOperationParams;
    }


    public async createAssetType(assetTypeConfiguration: IAssetType, source: string = 'system'): Promise<AssetType> {
        const schema = SchemaService.getInstance().getSchema("assetType");
        const newAssetType = schema.build(assetTypeConfiguration);

        const existingIndex = this._assetTypes.findIndex(
            (assetType) => assetType.name === assetTypeConfiguration.name && assetType.bundle.toString() === assetTypeConfiguration.bundle,
        );

        if (existingIndex >= 0) {
            throw new Error(`The AssetType ${newAssetType.name} can not be created. The asset type already exists.`);
        }

        this._assetTypes.push(newAssetType);
        const values = newAssetType.values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName,
            source,
            `Create asset type ${values.name}`,
            [{ action: 'ensureAssetType', params: this._migrationParams(values, bundleName) }],
        );
        return newAssetType;
    }


    public async updateAssetType(id: string, assetTypeConfiguration: IAssetType, source: string = 'system'): Promise<AssetType> {
        const existingIndex = this._assetTypes.findIndex((assetType) => assetType._hid.toString() === id);

        if (existingIndex < 0) {
            throw new Error(`The AssetType ${assetTypeConfiguration.name} with the id ${id} does not exist.`);
        }

        const previous = this._assetTypes[existingIndex].values;
        this._assetTypes[existingIndex] = this._assetTypes[existingIndex].schema.build(
            assetTypeConfiguration,
            previous,
        );
        const values = this._assetTypes[existingIndex].values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName,
            source,
            `Update asset type ${values.name}`,
            [{ action: 'ensureAssetType', params: this._migrationParams(values, bundleName, previous) }],
        );
        return this._assetTypes[existingIndex];
    }


    public async removeAssetType(id: string, source: string = 'system'): Promise<void> {
        const existingIndex = this._assetTypes.findIndex((assetType) => assetType._hid.toString() === id);
        if (existingIndex < 0) {
            throw new Error(`The AssetType with the id ${id} does not exist.`);
        }

        const values = this._assetTypes[existingIndex].values;
        const bundleName = this._getBundleName(values.bundle.toString());
        this._assetTypes.splice(existingIndex, 1);
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName,
            source,
            `Remove asset type ${values.name}`,
            [{ action: 'removeAssetType', params: {
                name: values.name,
                bundle: bundleName,
                bundleHid: values.bundle.toString(),
            } as IMigrationOperationParams }],
        );
    }


    getAssetTypeById(id: string): AssetType | undefined {
        return this._assetTypes.find((assetType) => assetType._hid.toString() === id);
    }


    getAssetTypeByName(bundle: string, name: string): AssetType | undefined {
        return this._assetTypes.find((assetType) => assetType.name === name && assetType.bundle.toString() === bundle);
    }


    getAssetTypes(args?: { limit?: number; skip?: number; sort?: IListSort; filter?: Filter; q?: string; }): IListResponse<AssetType> {
        if (args) {
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : { fields: {}, _hid: "" };
            const query = new Query(filter.fields);

            // Query against raw values so $eq compares against strings (same
            // pattern as DashboardService.getDashboards).
            const assetTypesRaw = (this._assetTypes.map((a) => a.cloneValues()) as IAssetType[])
                .filter((a) => matchesFreeText(a, args.q));
            const cursor = query.find<IAssetType>(assetTypesRaw);
            const count = query.find(assetTypesRaw).count();

            cursor.sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit);

            const list = cursor.all() as IAssetType[];

            const data = list
                .map((item) => this._assetTypes.find((a) => a._hid.toString() === item._hid?.toString()))
                .filter((a): a is AssetType => !!a);

            return {
                data,
                length: count,
            };
        }

        return {
            data: this._assetTypes,
            length: this._assetTypes.length,
        };
    }
}

export default AssetTypeService;
