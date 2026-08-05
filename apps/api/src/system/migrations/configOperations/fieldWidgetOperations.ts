import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { pluralizeType } from '../../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext } from './types.js';
import { findBundleHid, configChangeKind } from './helpers.js';


export async function fieldWidgetChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'fieldWidget', params, ['label', 'description', 'widgetType', 'forField', 'configuration', 'deleted']);
}


export async function ensureFieldWidget(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'fieldWidget', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) data.label = label;
        if (params.description !== undefined) data.description = params.description;
        if (params.widgetType !== undefined) data.widgetType = params.widgetType;
        if (params.forField !== undefined) data.forField = params.forField;
        if (params.configuration !== undefined) data.configuration = params.configuration;
        if (params.deleted !== undefined) data.deleted = params.deleted;
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated fieldWidget "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('FieldWidget').toString();
    const widgetData: Record<string, unknown> = {
        _hid: hid,
        type: 'fieldWidget',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
    };
    if (params.description) widgetData.description = params.description;
    if (params.widgetType) widgetData.widgetType = params.widgetType;
    if (params.forField) widgetData.forField = params.forField;
    if (params.configuration) widgetData.configuration = params.configuration;

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('fieldWidget'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.fieldWidget.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(widgetData));
    consoleLog(`Created fieldWidget "${name}" in bundle "${bundle}"`);
}


export async function removeFieldWidget(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const widgetFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'fieldWidget', name, bundle: bundleHid },
    );

    if (!widgetFile) {
        throw new Error(`FieldWidget "${name}" not found`);
    }

    const data = widgetFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(
        data,
        widgetFile.path,
        widgetFile.filename,
        widgetFile.fileFormat,
        ['name', 'type'],
    );
    consoleLog(`Deleted fieldWidget "${name}"`);
}
