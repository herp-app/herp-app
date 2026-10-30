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
 * @file The timeline migration operations by name — ensureTimeline, removeTimeline and their change
 * detection. Timeline is a registered config type (timeline.configType.ts), so a migration reaches
 * the generic operations instead; these stay as the reference the differential and replay specs
 * hold the generic ones to, and run only while Timeline is not registered (a spec empties the
 * registry). They write what its descriptor writes, the counts of B3c included.
 */

/** The counts of the feed (B3c): 0 is kept, a cleared value (null or "") is never written and deletes the key. */
const COUNT_KEYS = ['pageSize', 'collapseThreshold', 'collapseVisibleBefore', 'collapseVisibleAfter'];

function isClearedCount(value: unknown): boolean {
    return value === null || value === '';
}

export async function timelineChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'timeline', params, ['label', 'description', ...COUNT_KEYS, 'target', 'sources', 'actions', 'deleted']);
}


export async function ensureTimeline(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'timeline', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) data.label = label;
        if (params.description !== undefined) data.description = params.description;
        for (const key of COUNT_KEYS) {
            if (params[key] !== undefined && isClearedCount(params[key])) {
                delete data[key];
            } else if (params[key] !== undefined) {
                data[key] = params[key];
            }
        }
        if (params.target !== undefined) data.target = params.target;
        if (params.sources !== undefined) data.sources = params.sources;
        if (params.actions !== undefined) data.actions = params.actions;
        if (params.deleted !== undefined) data.deleted = params.deleted;
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated timeline "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('Timeline').toString();
    const timelineData: Record<string, unknown> = {
        _hid: hid,
        type: 'timeline',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
    };
    if (params.description) timelineData.description = params.description;
    for (const key of COUNT_KEYS) {
        if (params[key] !== undefined && !isClearedCount(params[key])) {
            timelineData[key] = params[key];
        }
    }
    if (params.target) timelineData.target = params.target;
    if (params.sources) timelineData.sources = params.sources;
    if (params.actions) timelineData.actions = params.actions;

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('timeline'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.timeline.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(timelineData));
    consoleLog(`Created timeline "${name}" in bundle "${bundle}"`);
}


export async function removeTimeline(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const timelineFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'timeline', name, bundle: bundleHid },
    );

    if (!timelineFile) {
        throw new Error(`Timeline "${name}" not found`);
    }

    const data = timelineFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(
        data,
        timelineFile.path,
        timelineFile.filename,
        timelineFile.fileFormat,
        ['name', 'type'],
    );
    consoleLog(`Deleted timeline "${name}"`);
}
