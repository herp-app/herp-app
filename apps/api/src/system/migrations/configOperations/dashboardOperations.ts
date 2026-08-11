import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { pluralizeType } from '../../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext } from './types.js';
import { findBundleHid, configChangeKind } from './helpers.js';


export async function dashboardChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'dashboard', params, ['label', 'description', 'layouts', 'deleted']);
}


export async function ensureDashboard(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'dashboard', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) data.label = label;
        if (params.description !== undefined) data.description = params.description;
        if (params.layouts !== undefined) data.layouts = params.layouts;
        if (params.deleted !== undefined) data.deleted = params.deleted;
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated dashboard "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('Dashboard').toString();
    const dashboardData: Record<string, unknown> = {
        _hid: hid,
        type: 'dashboard',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
    };
    if (params.description) dashboardData.description = params.description;
    if (params.layouts) dashboardData.layouts = params.layouts;

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('dashboard'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.dashboard.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(dashboardData));
    consoleLog(`Created dashboard "${name}" in bundle "${bundle}"`);
}


export async function removeDashboard(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const dashboardFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'dashboard', name, bundle: bundleHid },
    );

    if (!dashboardFile) {
        throw new Error(`Dashboard "${name}" not found`);
    }

    const data = dashboardFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(
        data,
        dashboardFile.path,
        dashboardFile.filename,
        dashboardFile.fileFormat,
        ['name', 'type'],
    );
    consoleLog(`Deleted dashboard "${name}"`);
}
