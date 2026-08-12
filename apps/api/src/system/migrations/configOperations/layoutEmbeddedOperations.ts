import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { pluralizeType } from '../../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext } from './types.js';
import { findBundleHid, configChangeKind } from './helpers.js';


export async function layoutEmbeddedChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'layoutEmbedded', params, ['label', 'description', 'embeddedType']);
}


export async function ensureLayoutEmbedded(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'layoutEmbedded', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (params.label !== undefined) data.label = params.label;
        if (params.description !== undefined) data.description = params.description;
        if (params.embeddedType !== undefined) data.embeddedType = params.embeddedType;
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated layoutEmbedded "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('LayoutEmbedded').toString();
    const layoutEmbeddedData: Record<string, unknown> = {
        _hid: hid,
        type: 'layoutEmbedded',
        bundle: bundleHid,
        name: name as string,
        label: (params.label || name) as string,
    };
    if (params.description !== undefined) layoutEmbeddedData.description = params.description;
    if (params.embeddedType !== undefined) layoutEmbeddedData.embeddedType = params.embeddedType;

    // Kept next to the layout configs: his keeps layoutEmbedded in the layouts/ folder, and a
    // layoutEmbedded is a layout variant — one folder, not a near-duplicate `layoutEmbeddeds/`.
    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('layout'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.layoutEmbedded.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(layoutEmbeddedData));
    consoleLog(`Created layoutEmbedded "${name}" in bundle "${bundle}"`);
}


export async function removeLayoutEmbedded(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const file = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'layoutEmbedded', name, bundle: bundleHid },
    );

    if (!file) {
        throw new Error(`LayoutEmbedded "${name}" not found`);
    }

    await Fs.promises.unlink(file.fullPath);
    consoleLog(`Removed layoutEmbedded "${name}"`);
}
