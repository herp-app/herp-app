import * as Fs from 'fs';
import type { IMigrationOperationParams } from 'herp-types';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import type { ConfigOperationContext, EntityConfig, FieldConfig } from './types.js';
import { findBundleHid, findEntity, writeYaml, writeEntityBack, ensureStandaloneField, addFieldToEntity } from './helpers.js';


export async function ensureField(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { entity, name, bundle, fieldType, label } = params;
    const bundleHid = await findBundleHid(ctx, bundle);

    if (!entity) {
        await ensureStandaloneField(ctx, name, fieldType, bundle, bundleHid, label || name, params);
        return;
    }

    const entityFile = await findEntity(ctx, entity, bundleHid);
    if (!entityFile) {
        throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
    }

    const entityData = entityFile.data as EntityConfig;
    if (entityData.fields?.[name]) {
        consoleLog(`Field "${name}" already exists on entity "${entity}", skipping`);
        return;
    }

    await addFieldToEntity(ctx, entityFile, name, fieldType, bundle, bundleHid, label || name, params);
}


export async function addField(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { entity, name, bundle, fieldType, label } = params;
    const bundleHid = await findBundleHid(ctx, bundle);
    const entityFile = await findEntity(ctx, entity, bundleHid);
    if (!entityFile) {
        throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
    }

    const entityData = entityFile.data as EntityConfig;
    if (entityData.fields?.[name]) {
        throw new Error(`Field "${name}" already exists on entity "${entity}"`);
    }

    await addFieldToEntity(ctx, entityFile, name, fieldType, bundle, bundleHid, label || name, params);
}


export async function removeField(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { entity, name, bundle } = params;
    const bundleHid = await findBundleHid(ctx, bundle);
    const entityFile = await findEntity(ctx, entity, bundleHid);
    if (!entityFile) {
        throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
    }

    const entityData = entityFile.data as EntityConfig;
    const fieldHid = entityData.fields?.[name];
    if (!fieldHid) {
        throw new Error(`Field "${name}" not found on entity "${entity}"`);
    }

    delete entityData.fields[name];
    await writeEntityBack(ctx, entityFile);

    const fieldFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'field', _hid: fieldHid },
    );
    if (fieldFile) {
        await Fs.promises.unlink(fieldFile.fullPath);
        consoleLog(`Removed field file for "${name}"`);
    }

    consoleLog(`Removed field "${name}" from entity "${entity}"`);
}


export async function renameField(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { entity, from, to, bundle, label } = params;
    const bundleHid = await findBundleHid(ctx, bundle);
    const entityFile = await findEntity(ctx, entity, bundleHid);
    if (!entityFile) {
        throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
    }

    const entityData = entityFile.data as EntityConfig;
    const fieldHid = entityData.fields?.[from];
    if (!fieldHid) {
        throw new Error(`Field "${from}" not found on entity "${entity}"`);
    }
    if (entityData.fields[to]) {
        throw new Error(`Field "${to}" already exists on entity "${entity}"`);
    }

    const fieldFile = await ctx.fileAdapter.findFile<FieldConfig>(
        ctx.configurationsPath,
        { type: 'field', _hid: fieldHid },
    );
    if (fieldFile) {
        fieldFile.data.name = to;
        if (label) fieldFile.data.label = label;
        await writeYaml(fieldFile.fullPath, fieldFile.data);
    }

    delete entityData.fields[from];
    entityData.fields[to] = fieldHid;
    await writeEntityBack(ctx, entityFile);

    consoleLog(`Renamed field "${from}" to "${to}" on entity "${entity}"`);
}


export async function changeFieldType(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { entity, name, bundle, to, from } = params;
    const bundleHid = await findBundleHid(ctx, bundle);
    const entityFile = await findEntity(ctx, entity, bundleHid);
    if (!entityFile) {
        throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
    }

    const entityData = entityFile.data as EntityConfig;
    const fieldHid = entityData.fields?.[name];
    if (!fieldHid) {
        throw new Error(`Field "${name}" not found on entity "${entity}"`);
    }

    const fieldFile = await ctx.fileAdapter.findFile<FieldConfig>(
        ctx.configurationsPath,
        { type: 'field', _hid: fieldHid },
    );
    if (!fieldFile) {
        throw new Error(`Field file not found for "${name}" (_hid: ${fieldHid})`);
    }

    if (from && fieldFile.data.fieldType !== from) {
        throw new Error(
            `Expected field "${name}" to have type "${from}" but found "${fieldFile.data.fieldType}"`,
        );
    }

    const newHid = generateNewId(`Field__${to}`).toString();
    fieldFile.data.fieldType = to;
    fieldFile.data._hid = newHid;
    await writeYaml(fieldFile.fullPath, fieldFile.data);

    entityData.fields[name] = newHid;
    await writeEntityBack(ctx, entityFile);

    consoleLog(`Changed field "${name}" type from "${from || fieldFile.data.fieldType}" to "${to}"`);
}


export async function setDefault(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { entity, name, bundle } = params;
    const defaultValue = params.default;
    const bundleHid = await findBundleHid(ctx, bundle);
    const entityFile = await findEntity(ctx, entity, bundleHid);
    if (!entityFile) {
        throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
    }

    const entityData = entityFile.data as EntityConfig;
    const fieldHid = entityData.fields?.[name];
    if (!fieldHid) {
        throw new Error(`Field "${name}" not found on entity "${entity}"`);
    }

    const fieldFile = await ctx.fileAdapter.findFile<FieldConfig>(
        ctx.configurationsPath,
        { type: 'field', _hid: fieldHid },
    );
    if (!fieldFile) {
        throw new Error(`Field file not found for "${name}" (_hid: ${fieldHid})`);
    }

    fieldFile.data.defaultValue = defaultValue;
    await writeYaml(fieldFile.fullPath, fieldFile.data);

    consoleLog(`Set default value for field "${name}" on entity "${entity}"`);
}
