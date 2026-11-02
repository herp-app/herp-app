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
 * @file Migration operations of form configurations: change detection, the `ensureForm` writer
 * (update keeps unset keys, deletes cleared optional ones; create writes the given keys) and
 * `removeForm` (soft delete).
 */


export async function formChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'form', params, ['label', 'description', 'headerTitle', 'defaultFieldDesign', 'defaultLabelPlacement', 'entity', 'layouts', 'actions', 'actionLayout', 'contextSchema', 'deleted']);
}


export async function ensureForm(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'form', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) data.label = label;
        if (params.description !== undefined) data.description = params.description;
        if (params.headerTitle !== undefined) data.headerTitle = params.headerTitle;
        // Host presentation defaults: persisted when set, the yml key deleted when cleared.
        assignOptional(data, params, 'defaultFieldDesign');
        assignOptional(data, params, 'defaultLabelPlacement');
        if (params.entity !== undefined) data.entity = params.entity;
        if (params.layouts !== undefined) data.layouts = params.layouts;
        if (params.actions !== undefined) data.actions = params.actions;
        if (params.actionLayout !== undefined) data.actionLayout = params.actionLayout;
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
        consoleLog(`Updated form "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('Form').toString();
    const formData: Record<string, unknown> = {
        _hid: hid,
        type: 'form',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
    };
    if (params.description) formData.description = params.description;
    if (params.headerTitle) formData.headerTitle = params.headerTitle;
    // Host presentation defaults — written only when set (`null` means unset).
    if (params.defaultFieldDesign != null) formData.defaultFieldDesign = params.defaultFieldDesign;
    if (params.defaultLabelPlacement != null) formData.defaultLabelPlacement = params.defaultLabelPlacement;
    if (params.entity) formData.entity = params.entity;
    if (params.layouts) formData.layouts = params.layouts;
    if (params.actions) formData.actions = params.actions;
    if (params.actionLayout) formData.actionLayout = params.actionLayout;
    if (params.contextSchema && Object.keys(params.contextSchema as object).length > 0) formData.contextSchema = params.contextSchema;

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('form'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.form.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(formData));
    consoleLog(`Created form "${name}" in bundle "${bundle}"`);
}


export async function removeForm(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const formFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'form', name, bundle: bundleHid },
    );

    if (!formFile) {
        throw new Error(`Form "${name}" not found`);
    }

    const data = formFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(
        data,
        formFile.path,
        formFile.filename,
        formFile.fileFormat,
        ['name', 'type'],
    );
    consoleLog(`Deleted form "${name}"`);
}
