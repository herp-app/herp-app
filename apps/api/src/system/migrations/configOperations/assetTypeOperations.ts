import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { pluralizeType } from '../../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext } from './types.js';
import { findBundleHid, configChangeKind } from './helpers.js';

/**
 * Every persisted AssetType key must be listed here AND handled in
 * ensureAssetType — otherwise the field silently never reaches the yml
 * (see CLAUDE.md config-migration rule).
 */
const ASSET_TYPE_KEYS = ['label', 'description', 'allowed', 'fields', 'viewer', 'previewService', 'constraints', 'versioning', 'deleted'];


export async function assetTypeChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'assetType', params, ASSET_TYPE_KEYS);
}


export async function ensureAssetType(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'assetType', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) data.label = label;
        if (params.allowed !== undefined) data.allowed = params.allowed;
        if (params.deleted !== undefined) data.deleted = params.deleted;
        // Optional keys: an empty value means the user cleared the field in
        // the designer — delete the yml key rather than writing an empty one.
        for (const key of ['description', 'fields', 'viewer', 'previewService', 'constraints', 'versioning']) {
            if (params[key] === undefined) continue;
            const value = params[key];
            const isEmpty = !value || (typeof value === 'object' && Object.keys(value as object).length === 0);
            if (isEmpty) delete data[key]; else data[key] = value;
        }
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated asset type "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('AssetType').toString();
    const assetTypeData: Record<string, unknown> = {
        _hid: hid,
        type: 'assetType',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
    };
    for (const key of ASSET_TYPE_KEYS) {
        if (key !== 'label' && params[key] !== undefined) assetTypeData[key] = params[key];
    }

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('assetType'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.assetType.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(assetTypeData));
    consoleLog(`Created asset type "${name}" in bundle "${bundle}"`);
}


export async function removeAssetType(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const assetTypeFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'assetType', name, bundle: bundleHid },
    );

    if (!assetTypeFile) {
        throw new Error(`Asset type "${name}" not found`);
    }

    const data = assetTypeFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(
        data,
        assetTypeFile.path,
        assetTypeFile.filename,
        assetTypeFile.fileFormat,
        ['name', 'type'],
    );
    consoleLog(`Deleted asset type "${name}"`);
}
