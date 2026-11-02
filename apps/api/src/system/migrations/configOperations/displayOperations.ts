import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { pluralizeType } from '../../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext } from './types.js';
import { findBundleHid, configChangeKind, assignOptional } from './helpers.js';

/**
 * @file Migration operations of display configurations: change detection, the `ensureDisplay`
 * writer (update keeps unset keys, deletes cleared optional ones; create writes the given keys)
 * and `removeDisplay` (soft delete).
 */


export async function displayChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'display', params, ['label', 'description', 'headerTitle', 'defaultFieldDesign', 'defaultLabelPlacement', 'hideEmptyFields', 'entity', 'layouts', 'actions', 'contextSchema', 'deleted']);
}


export async function ensureDisplay(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'display', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) data.label = label;
        if (params.description !== undefined) data.description = params.description;
        if (params.headerTitle !== undefined) data.headerTitle = params.headerTitle;
        // Host presentation defaults: persisted when set, the yml key deleted when cleared
        // (the service sends `null` for unset, and `hideEmptyFields` only as `true`).
        assignOptional(data, params, 'defaultFieldDesign');
        assignOptional(data, params, 'defaultLabelPlacement');
        assignOptional(data, params, 'hideEmptyFields');
        if (params.entity !== undefined) data.entity = params.entity;
        if (params.layouts !== undefined) data.layouts = params.layouts;
        if (params.actions !== undefined) data.actions = params.actions;
        if (params.contextSchema !== undefined) {
            // Persist when non-empty; delete the yml key when cleared.
            if (params.contextSchema && Object.keys(params.contextSchema as object).length > 0) data.contextSchema = params.contextSchema;
            else delete data.contextSchema;
        }
        if (params.deleted !== undefined) data.deleted = params.deleted;
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated display "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('Display').toString();
    const displayData: Record<string, unknown> = {
        _hid: hid,
        type: 'display',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
    };
    if (params.description) displayData.description = params.description;
    if (params.headerTitle) displayData.headerTitle = params.headerTitle;
    // Host presentation defaults — written only when set (`null` means unset).
    if (params.defaultFieldDesign != null) displayData.defaultFieldDesign = params.defaultFieldDesign;
    if (params.defaultLabelPlacement != null) displayData.defaultLabelPlacement = params.defaultLabelPlacement;
    if (params.hideEmptyFields != null) displayData.hideEmptyFields = params.hideEmptyFields;
    if (params.entity) displayData.entity = params.entity;
    if (params.layouts) displayData.layouts = params.layouts;
    if (params.actions) displayData.actions = params.actions;
    if (params.contextSchema && Object.keys(params.contextSchema as object).length > 0) displayData.contextSchema = params.contextSchema;

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('display'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.display.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(displayData));
    consoleLog(`Created display "${name}" in bundle "${bundle}"`);
}


export async function removeDisplay(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const displayFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'display', name, bundle: bundleHid },
    );

    if (!displayFile) {
        throw new Error(`Display "${name}" not found`);
    }

    const data = displayFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(
        data,
        displayFile.path,
        displayFile.filename,
        displayFile.fileFormat,
        ['name', 'type'],
    );
    consoleLog(`Deleted display "${name}"`);
}
