import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams, ConfigChangeKind, IRequirement } from 'herp-types';
import { generateNewId } from '../utils/idProvider/IdProvider.js';
import { consoleLog } from '../utils/helper.js';
import type { ConfigOperationContext, BundleConfig } from '../migrations/configOperations/types.js';
import { configChangeKind } from '../migrations/configOperations/helpers.js';

/**
 * @file The bundle migration operations, the hooks of Bundle's descriptor (bundle.configType.ts): a
 * bundle is found by its name alone and filed as `<name>/<name>.bundle.yml`. An update writes each
 * key sent, but deletes the description for a cleared one (null or ""), a create writes the keys
 * that hold a value, a remove unlinks the file, and the change detection compares label,
 * description, icon, color and requires. `requires` (what the core of the bundle needs) is written
 * as sent, deleted for a cleared list (null or no entry) and left alone when it is not sent, as by a
 * designer save.
 */

/** Whether a `requires` param is a cleared list: null, or anything but a list with an entry. */
function isClearedRequires(requires: unknown): boolean {
    return !(Array.isArray(requires) && requires.length > 0);
}


export async function bundleChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    // A cleared list equals a missing key: compared as not sent when the bundle has none either.
    const compared = { ...params };
    if (compared.requires !== undefined && isClearedRequires(compared.requires)) {
        const bundleFile = await ctx.fileAdapter.findFile<BundleConfig>(ctx.configurationsPath, { type: 'bundle', name: params.name });
        if (!bundleFile || bundleFile.data.requires === undefined) {
            delete compared.requires;
        }
    }
    return configChangeKind(ctx, 'bundle', compared, ['label', 'description', 'icon', 'color', 'requires']);
}


export async function ensureBundle(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, label, description, _hid } = params;

    const bundleFile = await ctx.fileAdapter.findFile<BundleConfig>(
        ctx.configurationsPath,
        { type: 'bundle', name },
    );

    if (bundleFile) {
        const data = bundleFile.data;
        if (label !== undefined) { data.label = label as string; }
        if (description === null || description === '') { delete data.description; } else if (description !== undefined) { data.description = description; }
        if (params.icon !== undefined) { data.icon = params.icon as string; }
        if (params.color !== undefined) { data.color = params.color as string; }
        if (params.requires !== undefined) {
            if (isClearedRequires(params.requires)) { delete data.requires; } else { data.requires = params.requires as Array<IRequirement>; }
        }
        await ctx.fileAdapter.writeFile(
            data,
            bundleFile.path,
            bundleFile.filename,
            bundleFile.fileFormat,
            ['_hid', 'type'],
        );
        consoleLog(`Updated bundle "${name}"`);
        return;
    }

    const hid = (_hid as string) || generateNewId('Bundle').toString();
    const bundleData: BundleConfig = {
        _hid: hid,
        type: 'bundle',
        name: name as string,
        label: (label || name) as string,
    };
    if (description) { bundleData.description = description; }
    if (params.icon) { bundleData.icon = params.icon as string; }
    if (params.color) { bundleData.color = params.color as string; }
    if (!isClearedRequires(params.requires)) { bundleData.requires = params.requires as Array<IRequirement>; }

    const bundleDirPath = Path.join(ctx.configurationsPath, name as string);
    await Fs.promises.mkdir(bundleDirPath, { recursive: true });

    const filePath = Path.join(bundleDirPath, `${name}.bundle.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(bundleData));
    consoleLog(`Created bundle "${name}"`);
}


export async function removeBundle(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name } = params;

    const bundleFile = await ctx.fileAdapter.findFile<BundleConfig>(
        ctx.configurationsPath,
        { type: 'bundle', name },
    );

    if (!bundleFile) {
        throw new Error(`Bundle "${name}" not found`);
    }

    await Fs.promises.unlink(bundleFile.fullPath);
    consoleLog(`Removed bundle "${name}"`);
}
