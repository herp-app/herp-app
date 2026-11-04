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
 * @file The persona migration operations by name — ensurePersona, removePersona and their change
 * detection. Persona is a registered config type (persona.configType.ts), so a migration reaches the
 * generic operations instead; these stay as the reference the differential and replay specs hold the
 * generic ones to, and run only while Persona is not registered (a spec empties the registry). They
 * write what its descriptor writes, the description included.
 */


export async function personaChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    return configChangeKind(ctx, 'persona', params, ['label', 'description', 'icon', 'color', 'primaryMenu', 'weight', 'deleted']);
}


export async function ensurePersona(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'persona', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) data.label = label;
        if (params.description !== undefined) data.description = params.description;
        if (params.icon !== undefined) data.icon = params.icon;
        if (params.color !== undefined) data.color = params.color;
        if (params.primaryMenu !== undefined) data.primaryMenu = params.primaryMenu;
        if (params.weight !== undefined) data.weight = params.weight;
        if (params.deleted !== undefined) data.deleted = params.deleted;
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated persona "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('Persona').toString();
    const personaData: Record<string, unknown> = {
        _hid: hid,
        type: 'persona',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
        weight: params.weight ?? 0,
    };
    if (params.description) personaData.description = params.description;
    if (params.icon) personaData.icon = params.icon;
    if (params.color) personaData.color = params.color;
    if (params.primaryMenu) personaData.primaryMenu = params.primaryMenu;

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('persona'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.persona.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(personaData));
    consoleLog(`Created persona "${name}" in bundle "${bundle}"`);
}


export async function removePersona(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const personaFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'persona', name, bundle: bundleHid },
    );

    if (!personaFile) {
        throw new Error(`Persona "${name}" not found`);
    }

    const data = personaFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(
        data,
        personaFile.path,
        personaFile.filename,
        personaFile.fileFormat,
        ['name', 'type'],
    );
    consoleLog(`Deleted persona "${name}"`);
}
