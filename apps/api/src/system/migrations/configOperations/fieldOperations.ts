import * as Fs from 'fs';
import type { IMigrationOperationParams } from 'herp-types';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import _ from 'lodash';
import type { ConfigOperationContext, EntityConfig, FieldConfig } from './types.js';
import { findBundleHid, findEntity, writeEntityBack, ensureStandaloneField, addFieldToEntity } from './helpers.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';


const FIELD_EXCLUDE_KEYS = new Set([
    'entity', 'name', 'bundle', 'bundleHid', 'fieldType', 'label',
    'optional', 'default', '_hid', 'type',
]);


export async function hasFieldChanges(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<boolean> {
    let bundleHid: string;
    try {
        bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return true;
    }

    if (!params.entity) {
        // Standalone field — looked up by _hid
        if (!params._hid) return true;

        const existing = await ctx.fileAdapter.findFile<FieldConfig>(
            ctx.configurationsPath,
            { type: 'field', _hid: params._hid as string },
        );
        if (!existing) return true;

        const data = existing.data as Record<string, unknown>;

        // Check known mapped fields
        if (params.fieldType !== undefined && !_.isEqual(data.fieldType, params.fieldType)) return true;
        if (params.label !== undefined && !_.isEqual(data.label, params.label)) return true;
        if (params.optional !== undefined && !_.isEqual(data.optional, params.optional)) return true;
        if (params.default !== undefined && !_.isEqual(data.defaultValue, params.default)) return true;

        // Check passthrough fields
        for (const [key, value] of Object.entries(params)) {
            if (FIELD_EXCLUDE_KEYS.has(key)) continue;
            // Skip when disk has no value and param is falsy (default) —
            // cloneValues() includes defaults like protected:false that
            // are not stored in the YAML config file.
            if (data[key] === undefined && !value) continue;
            if (!_.isEqual(data[key], value)) return true;
        }

        return false;
    }

    // Entity field — check if field already exists on entity. Match by the
    // field hid (under ANY key), not just by `name`: the entity may reference
    // this field under a fieldKey that differs from `field.name` (editable in
    // yml). A pure name-key check would miss it and re-add the field.
    const entityFile = await findEntity(ctx, params.entity, bundleHid);
    if (!entityFile) return true;

    const fields = entityFile.data.fields;
    if (fields?.[params.name as string]) return false;
    const checkHid = params._hid ? String(params._hid) : undefined;
    if (checkHid && fields && Object.values(fields).some((h) => String(h) === checkHid)) return false;
    return true;
}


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
    // Guard against re-adding a field that is already referenced under a
    // DIFFERENT key (fieldKey ≠ field.name is allowed via yml). Match by hid.
    const ensureHid = params._hid ? String(params._hid) : undefined;
    if (ensureHid && entityData.fields && Object.values(entityData.fields).some((h) => String(h) === ensureHid)) {
        consoleLog(`Field "${ensureHid}" already referenced on entity "${entity}" under a different key, skipping`);
        return;
    }

    await addFieldToEntity(ctx, entityFile, name, fieldType, bundle, bundleHid, label || name, params);
}


/**
 * Dock an already-created field (referenced by hid) into an entity under a given key.
 *
 * Purely additive and idempotent: it sets exactly `entityData.fields[key]` and never touches other
 * entries, so admin- or other-service-added fields on the entity survive. Unlike `ensureField`, it
 * does NOT create the field (the field must already exist, e.g. from a prior standalone
 * `ensureField`) and it keys the entity map by an explicit `key` rather than the field name — so the
 * same field can be docked into multiple entities, each with its own key.
 */
export async function ensureFieldInEntity(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { entity, bundle } = params;
    const key = String(params.key);
    const fieldHid = String(params.field);
    const bundleHid = await findBundleHid(ctx, bundle);

    const entityFile = await findEntity(ctx, entity, bundleHid);
    if (!entityFile) {
        throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
    }

    const entityData = entityFile.data as EntityConfig;
    if (entityData.fields?.[key] && String(entityData.fields[key]) === fieldHid) {
        consoleLog(`Field "${fieldHid}" already docked on entity "${entity}" under key "${key}", skipping`);
        return;
    }

    const fieldFile = await ctx.fileAdapter.findFile<FieldConfig>(
        ctx.configurationsPath,
        { type: 'field', _hid: fieldHid },
    );

    // System fields (deleted, createdBy, createdAt, …) are seeded in code, not in the configurations
    // folder, so findFile never sees them although they are docked into virtually every entity.
    // Refusing them here breaks any migration that rebuilds an entity's fields map from scratch —
    // which is exactly what a captured bundle does, since ensureEntity omits the map on purpose.
    if (!fieldFile && !SystemConfigurationService.getInstance().hasConfiguration('field', fieldHid)) {
        throw new Error(`Field "${fieldHid}" not found in bundle "${bundle}" — create it with ensureField first`);
    }

    if (!entityData.fields) entityData.fields = {};
    entityData.fields[key] = fieldHid;
    await writeEntityBack(ctx, entityFile);

    consoleLog(`Docked field "${fieldHid}" into entity "${entity}" under key "${key}"`);
}


export async function hasFieldInEntityChanges(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<boolean> {
    const bundleHid = await findBundleHid(ctx, params.bundle);
    const entityFile = await findEntity(ctx, params.entity, bundleHid);
    if (!entityFile) {
        // Entity missing — the ensure op will throw; report a change so it is attempted.
        return true;
    }
    const current = (entityFile.data as EntityConfig).fields?.[String(params.key)];
    return String(current) !== String(params.field);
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
    // Same field hid already referenced under a different key — don't add it
    // a second time (matches ensureField's guard).
    const addHid = params._hid ? String(params._hid) : undefined;
    if (addHid && entityData.fields && Object.values(entityData.fields).some((h) => String(h) === addHid)) {
        consoleLog(`Field "${addHid}" already referenced on entity "${entity}" under a different key, skipping`);
        return;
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
        await ctx.fileAdapter.writeFile(
            fieldFile.data,
            fieldFile.path,
            fieldFile.filename,
            fieldFile.fileFormat,
            ['_hid', 'type'],
        );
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
    await ctx.fileAdapter.writeFile(
        fieldFile.data,
        fieldFile.path,
        fieldFile.filename,
        fieldFile.fileFormat,
        ['_hid', 'type'],
    );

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
    await ctx.fileAdapter.writeFile(
        fieldFile.data,
        fieldFile.path,
        fieldFile.filename,
        fieldFile.fileFormat,
        ['_hid', 'type'],
    );

    consoleLog(`Set default value for field "${name}" on entity "${entity}"`);
}
