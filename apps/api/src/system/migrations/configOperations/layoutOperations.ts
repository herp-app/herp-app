import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams } from 'herp-types';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { pluralizeType } from '../../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext } from './types.js';
import { findBundleHid } from './helpers.js';


export async function ensureLayout(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'layout', name },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (params.label !== undefined) data.label = params.label;
        if (params.root !== undefined) data.root = params.root;
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated layout "${name}"`);
        return;
    }

    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);
    const hid = (params._hid as string) || generateNewId('Layout').toString();
    const layoutData: Record<string, unknown> = {
        _hid: hid,
        type: 'layout',
        bundle: bundleHid,
        name: name as string,
        label: (params.label || name) as string,
    };
    if (params.root) layoutData.root = params.root;

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('layout'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.layout.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(layoutData));
    consoleLog(`Created layout "${name}" in bundle "${bundle}"`);
}


export async function removeLayout(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name } = params;

    const layoutFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'layout', name },
    );

    if (!layoutFile) {
        throw new Error(`Layout "${name}" not found`);
    }

    await Fs.promises.unlink(layoutFile.fullPath);
    consoleLog(`Removed layout "${name}"`);
}
