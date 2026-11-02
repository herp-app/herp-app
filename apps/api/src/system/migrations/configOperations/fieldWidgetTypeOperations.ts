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
 * @file Migration operations of app-provided widget types: change detection and the
 * `ensureFieldWidgetType` writer over one shared list of optional keys (incl. frame, label
 * placement and the own-empty-state flag), deleting a key from the yml when it is cleared.
 */

/**
 * Every optional key of a `fieldWidgetType` document. Kept in one place because the writer, the
 * change detector and the "delete when cleared" rule must agree on it — a key missing here never
 * reaches the yml.
 */
const OPTIONAL_KEYS = [
    'description', 'widgetType', 'forFieldsOf', 'configurationSchema', 'exampleConfiguration', 'multiple', 'systemOnly', 'source', 'frame',
    'labelPlacement', 'ownEmptyState',
] as const;

export async function fieldWidgetTypeChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'fieldWidgetType', params, ['label', ...OPTIONAL_KEYS]);
}


/**
 * Write an app-provided widget type. Only configuration documents go through here — the built-in
 * widget types are code and never touch the yml tree.
 */
export async function ensureFieldWidgetType(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'fieldWidgetType', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (params.label !== undefined) data.label = params.label;
        for (const key of OPTIONAL_KEYS) {
            if (params[key] === undefined) continue;
            if (params[key] === null || params[key] === '') delete data[key];
            else data[key] = params[key];
        }
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated fieldWidgetType "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('FieldWidgetType').toString();
    const widgetTypeData: Record<string, unknown> = {
        _hid: hid,
        type: 'fieldWidgetType',
        bundle: bundleHid,
        name: name as string,
        label: (params.label || name) as string,
    };
    for (const key of OPTIONAL_KEYS) {
        if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
            widgetTypeData[key] = params[key];
        }
    }

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('fieldWidgetType'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.fieldWidgetType.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(widgetTypeData));
    consoleLog(`Created fieldWidgetType "${name}" in bundle "${bundle}"`);
}


export async function removeFieldWidgetType(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const file = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'fieldWidgetType', name, bundle: bundleHid },
    );

    if (!file) {
        throw new Error(`FieldWidgetType "${name}" not found`);
    }

    await Fs.promises.unlink(file.fullPath);
    consoleLog(`Removed fieldWidgetType "${name}"`);
}
