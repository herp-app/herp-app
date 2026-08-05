import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { pluralizeType } from '../../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext } from './types.js';
import { findBundleHid, configChangeKind } from './helpers.js';


export async function viewChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'view', params, ['label', 'description', 'entity', 'viewType', 'actions', 'defaultFilter', 'defaultSort', 'defaultLimit', 'predefinedFilters', 'defaultFieldDesign', 'deleted']);
}


export async function ensureView(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'view', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) data.label = label;
        if (params.description !== undefined) data.description = params.description;
        if (params.entity !== undefined) data.entity = params.entity;
        if (params.viewType !== undefined) data.viewType = params.viewType;
        if (params.actions !== undefined) data.actions = params.actions;
        // An empty value (`""` / `[]`) means the user cleared the field in the
        // designer — delete the yml key rather than writing an empty value.
        if (params.defaultFilter !== undefined) {
            if (params.defaultFilter) data.defaultFilter = params.defaultFilter; else delete data.defaultFilter;
        }
        if (params.defaultSort !== undefined) {
            if (params.defaultSort) data.defaultSort = params.defaultSort; else delete data.defaultSort;
        }
        if (params.defaultLimit !== undefined) data.defaultLimit = params.defaultLimit;
        if (params.defaultFieldDesign !== undefined) data.defaultFieldDesign = params.defaultFieldDesign;
        if (params.predefinedFilters !== undefined) {
            if (Array.isArray(params.predefinedFilters) && params.predefinedFilters.length > 0) data.predefinedFilters = params.predefinedFilters;
            else delete data.predefinedFilters;
        }
        if (params.deleted !== undefined) data.deleted = params.deleted;
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated view "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('View').toString();
    const viewData: Record<string, unknown> = {
        _hid: hid,
        type: 'view',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
    };
    if (params.description) viewData.description = params.description;
    if (params.entity) viewData.entity = params.entity;
    if (params.viewType) viewData.viewType = params.viewType;
    if (params.actions) viewData.actions = params.actions;
    if (params.defaultFilter) viewData.defaultFilter = params.defaultFilter;
    if (params.defaultSort) viewData.defaultSort = params.defaultSort;
    if (params.defaultLimit !== undefined) viewData.defaultLimit = params.defaultLimit;
    if (params.defaultFieldDesign !== undefined) viewData.defaultFieldDesign = params.defaultFieldDesign;
    if (Array.isArray(params.predefinedFilters) && params.predefinedFilters.length > 0) viewData.predefinedFilters = params.predefinedFilters;

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('view'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.view.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(viewData));
    consoleLog(`Created view "${name}" in bundle "${bundle}"`);
}


export async function removeView(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const viewFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'view', name, bundle: bundleHid },
    );

    if (!viewFile) {
        throw new Error(`View "${name}" not found`);
    }

    const data = viewFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(
        data,
        viewFile.path,
        viewFile.filename,
        viewFile.fileFormat,
        ['name', 'type'],
    );
    consoleLog(`Deleted view "${name}"`);
}
