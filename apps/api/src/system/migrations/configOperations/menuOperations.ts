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
 * @file The menu migration operations by name — ensureMenu, removeMenu and their change detection.
 * Menu is a registered config type (menu.configType.ts), so a migration reaches the generic
 * operations instead; these stay as the reference the differential and replay specs hold the generic
 * ones to, and run only while Menu is not registered (a spec empties the registry). They write what
 * its descriptor writes, the prefill included.
 */

/** A prefill is a list: anything but a non-empty one is never written and deletes the key. */
function isClearedPrefill(value: unknown): boolean {
    return !(Array.isArray(value) && value.length > 0);
}


export async function menuChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'menu', params, ['label', 'tabLabel', 'icon', 'parent', 'weight', 'action', 'hiddenInLeftSidebar', 'tooltip', 'prefill', 'deleted']);
}


export async function ensureMenu(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'menu', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) data.label = label;
        if (params.tabLabel !== undefined) data.tabLabel = params.tabLabel;
        if (params.icon !== undefined) data.icon = params.icon;
        if (params.parent !== undefined) data.parent = params.parent;
        if (params.weight !== undefined) data.weight = params.weight;
        if (params.action !== undefined) data.action = params.action;
        if (params.hiddenInLeftSidebar !== undefined) data.hiddenInLeftSidebar = params.hiddenInLeftSidebar;
        if (params.tooltip !== undefined) data.tooltip = params.tooltip;
        if (params.prefill !== undefined) {
            if (isClearedPrefill(params.prefill)) delete data.prefill; else data.prefill = params.prefill;
        }
        if (params.deleted !== undefined) data.deleted = params.deleted;
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated menu "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('Menu').toString();
    const menuData: Record<string, unknown> = {
        _hid: hid,
        type: 'menu',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
        weight: params.weight ?? 0,
        action: params.action ?? {},
    };
    if (params.tabLabel) menuData.tabLabel = params.tabLabel;
    if (params.icon) menuData.icon = params.icon;
    if (params.parent) menuData.parent = params.parent;
    if (params.hiddenInLeftSidebar) menuData.hiddenInLeftSidebar = params.hiddenInLeftSidebar;
    if (params.tooltip) menuData.tooltip = params.tooltip;
    if (!isClearedPrefill(params.prefill)) menuData.prefill = params.prefill;

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('menu'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.menu.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(menuData));
    consoleLog(`Created menu "${name}" in bundle "${bundle}"`);
}


export async function removeMenu(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const menuFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'menu', name, bundle: bundleHid },
    );

    if (!menuFile) {
        throw new Error(`Menu "${name}" not found`);
    }

    const data = menuFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(
        data,
        menuFile.path,
        menuFile.filename,
        menuFile.fileFormat,
        ['name', 'type'],
    );
    consoleLog(`Deleted menu "${name}"`);
}
