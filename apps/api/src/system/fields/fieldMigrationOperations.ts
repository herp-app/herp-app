import * as Fs from 'fs';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import { generateNewId } from '../utils/idProvider/IdProvider.js';
import { consoleLog } from '../utils/helper.js';
import _ from 'lodash';
import type { ConfigOperationContext, EntityConfig, EntityFile, FieldConfig } from '../migrations/configOperations/types.js';
import { findBundleHid, skipsMissingTarget } from '../migrations/configOperations/helpers.js';
import { createEntityFile, findEntity, writeEntityBack } from '../entities/entityFiles.js';
import { systemEntityOf } from '../entities/systemEntities.js';
import { ensureStandaloneField, addFieldToEntity, FIELD_EXCLUDE_KEYS } from './fieldFiles.js';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';
import { deliveryModeOf, featureKeyChanges } from '../configTypes/keyRules.js';
import { deliveredFieldParams } from './fieldDelivery.js';

/**
 * @file The field migration operations — ensureField, ensureFieldInEntity, addField, removeField,
 * renameField, changeFieldType, setDefault — and their change detectors, on the field and entity ymls.
 * The key `feature` of a standalone field is written by the one rule every writer follows
 * (fieldFiles), and its change detection counts a change of it as an update. The operations that
 * dock a field write the `fields` map of the entity only, never the `feature` key of the entity.
 * An operation that finds its entity or field missing throws, unless the run skips missing targets
 * (helpers.skipsMissingTarget: a migration of a feature whose objects did not all arrive).
 */


export async function fieldChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    let bundleHid: string;
    try {
        bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return 'create';
    }

    if (!params.entity) {
        // Standalone field — looked up by _hid
        if (!params._hid) { return 'create'; }

        const existing = await ctx.fileAdapter.findFile<FieldConfig>(
            ctx.configurationsPath,
            { type: 'field', _hid: params._hid as string },
        );
        if (!existing) { return 'create'; }

        const data = existing.data as Record<string, unknown>;

        // A delivery is compared by what it would write (fieldDelivery): the lists with its
        // entries merged in, without the keys of the instance, and for a dock nothing else.
        const delivery = deliveryModeOf(params);
        if (delivery) {
            params = deliveredFieldParams(data, params, delivery);
        }

        // The feature the field belongs to is no passthrough key. A dock never changes it.
        if (featureKeyChanges(data, params, delivery)) { return 'update'; }

        // Check known mapped fields
        if (params.fieldType !== undefined && !_.isEqual(data.fieldType, params.fieldType)) { return 'update'; }
        if (params.label !== undefined && !_.isEqual(data.label, params.label)) { return 'update'; }
        if (params.optional !== undefined && !_.isEqual(data.optional, params.optional)) { return 'update'; }
        if (params.default !== undefined && !_.isEqual(data.defaultValue, params.default)) { return 'update'; }

        // Check passthrough fields
        for (const [key, value] of Object.entries(params)) {
            if (FIELD_EXCLUDE_KEYS.has(key)) { continue; }
            // Skip when disk has no value and param is falsy (default) —
            // cloneValues() includes defaults like protected:false that
            // are not stored in the YAML config file.
            if (data[key] === undefined && !value) { continue; }
            if (!_.isEqual(data[key], value)) { return 'update'; }
        }

        return 'unchanged';
    }

    // Entity field — check if field already exists on entity. Match by the
    // field hid (under ANY key), not just by `name`: the entity may reference
    // this field under a fieldKey that differs from `field.name` (editable in
    // yml). A pure name-key check would miss it and re-add the field.
    const entityFile = await findEntity(ctx, params.entity, bundleHid);
    if (!entityFile) { return 'create'; }

    // Linked already, under this key or another one: ensureField skips it, so nothing happens —
    // including to the field's own definition, which this form of the operation never rewrites.
    const fields = entityFile.data.fields;
    if (fields?.[params.name as string]) { return 'unchanged'; }
    const checkHid = params._hid ? String(params._hid) : undefined;
    if (checkHid && fields && Object.values(fields).some((h) => String(h) === checkHid)) { return 'unchanged'; }
    return 'create';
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
        const problem = `Entity "${entity}" not found in bundle "${bundle}"`;
        if (skipsMissingTarget(problem)) { return; }
        throw new Error(problem);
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
 * The file of an entity the system provides in code, made when the first field is docked into it.
 * The file holds the identity of the entity and nothing of its own fields or settings: it is laid
 * over the system's entity when the entities are loaded (entities/systemEntities), so what the
 * system gives the entity stays and follows later versions of the core.
 *
 * @returns the new file, or null when the system provides no such entity
 */
async function systemEntityFile(ctx: ConfigOperationContext, name: string, bundleName: string, bundleHid: string): Promise<EntityFile | null> {
    const system = systemEntityOf({ bundle: bundleHid, name });
    if (!system) { return null; }
    await createEntityFile(ctx, { name, bundleName, bundleHid, label: String(system.label ?? name), hid: String(system._hid) });
    return findEntity(ctx, name, bundleHid);
}


/**
 * Dock an already-created field (referenced by hid) into an entity under a given key.
 *
 * Purely additive and idempotent: it sets exactly `entityData.fields[key]` and never touches other
 * entries, so admin- or other-app-added fields on the entity survive. Unlike `ensureField`, it
 * does NOT create the field (the field must already exist, e.g. from a prior standalone
 * `ensureField`) and it keys the entity map by an explicit `key` rather than the field name — so the
 * same field can be docked into multiple entities, each with its own key.
 */
export async function ensureFieldInEntity(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { entity, bundle } = params;
    const key = String(params.key);
    const fieldHid = String(params.field);
    const bundleHid = await findBundleHid(ctx, bundle);

    const entityFile = await findEntity(ctx, entity, bundleHid) ?? await systemEntityFile(ctx, String(entity), String(bundle), bundleHid);
    if (!entityFile) {
        const problem = `Entity "${entity}" not found in bundle "${bundle}"`;
        if (skipsMissingTarget(problem)) { return; }
        throw new Error(problem);
    }

    const entityData = entityFile.data as EntityConfig;
    if (entityData.fields?.[key] && String(entityData.fields[key]) === fieldHid) {
        consoleLog(`Field "${fieldHid}" already docked on entity "${entity}" under key "${key}", skipping`);
        return;
    }

    // Docked under a DIFFERENT key: the operator renamed the key in the yml, which is allowed —
    // the same guard ensureField and addField carry. Docking the hid a second time would give the
    // entity the field twice, once under each name.
    if (entityData.fields && Object.values(entityData.fields).some((docked) => String(docked) === fieldHid)) {
        consoleLog(`Field "${fieldHid}" already referenced on entity "${entity}" under a different key, skipping`);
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
        const problem = `Field "${fieldHid}" not found in bundle "${bundle}" — create it with ensureField first`;
        if (skipsMissingTarget(problem)) { return; }
        throw new Error(problem);
    }

    if (!entityData.fields) { entityData.fields = {}; }
    entityData.fields[key] = fieldHid;
    await writeEntityBack(ctx, entityFile);

    consoleLog(`Docked field "${fieldHid}" into entity "${entity}" under key "${key}"`);
}


export async function fieldInEntityChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    let bundleHid: string;
    try {
        // The hid the operation carries comes first, as everywhere else: on a first install the
        // bundle is created by an earlier operation of the same run and cannot be looked up yet.
        // Without this the classification threw before a single operation had been applied.
        bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return 'create'; // No bundle → no entity → nothing this field could already be docked into
    }

    const entityFile = await findEntity(ctx, params.entity, bundleHid);
    if (!entityFile) {
        // Entity missing — the ensure op will throw; report work so it is attempted rather than
        // skipped, and so the failure surfaces where it can be read.
        return 'create';
    }
    const fields = (entityFile.data as EntityConfig).fields ?? {};
    const current = fields[String(params.key)];
    if (current === undefined) {
        // Mirrors the executor's guard: a hid already referenced under a DIFFERENT key is an
        // operator's rename, and the dock skips — reporting "create" here re-ran it every time.
        return Object.values(fields).some((docked) => String(docked) === String(params.field))
            ? 'unchanged'
            : 'create';
    }
    return String(current) === String(params.field) ? 'unchanged' : 'update';
}


export async function addField(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { entity, name, bundle, fieldType, label } = params;
    const bundleHid = await findBundleHid(ctx, bundle);
    const entityFile = await findEntity(ctx, entity, bundleHid);
    if (!entityFile) {
        const problem = `Entity "${entity}" not found in bundle "${bundle}"`;
        if (skipsMissingTarget(problem)) { return; }
        throw new Error(problem);
    }

    const entityData = entityFile.data as EntityConfig;
    const addHid = params._hid ? String(params._hid) : undefined;
    if (entityData.fields?.[name]) {
        // The end state — this field under this name — is already there: a deployed configuration
        // lands before its history replays here, so "already exists" is done, not a failure. Only
        // a provably DIFFERENT field under the name is a genuine conflict.
        if (addHid && String(entityData.fields[name]) !== addHid) {
            throw new Error(`Field "${name}" already exists on entity "${entity}" with a different id`);
        }
        consoleLog(`Field "${name}" already exists on entity "${entity}", skipping`);
        return;
    }
    // Same field hid already referenced under a different key — don't add it
    // a second time (matches ensureField's guard).
    if (addHid && entityData.fields && Object.values(entityData.fields).some((h) => String(h) === addHid)) {
        consoleLog(`Field "${addHid}" already referenced on entity "${entity}" under a different key, skipping`);
        return;
    }

    await addFieldToEntity(ctx, entityFile, name, fieldType, bundle, bundleHid, label || name, params);
}


/**
 * Instruction detectors — `unchanged` means the end state is already reached, which is what lets a
 * retried migration skip instead of re-executing into its own success. An absent entity classifies
 * as work on purpose: the run then surfaces the real error instead of hiding it as "nothing to do".
 */
export async function removeFieldChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    try {
        const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
        const entityFile = await findEntity(ctx, params.entity, bundleHid);
        if (!entityFile) { return 'update'; }
        const entityData = entityFile.data as EntityConfig;
        return entityData.fields?.[params.name] ? 'update' : 'unchanged';
    } catch {
        return 'update';
    }
}


export async function renameFieldChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    try {
        const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
        const entityFile = await findEntity(ctx, params.entity, bundleHid);
        if (!entityFile) { return 'update'; }
        const entityData = entityFile.data as EntityConfig;
        if (entityData.fields?.[params.from]) { return 'update'; }
        return entityData.fields?.[params.to] ? 'unchanged' : 'update';
    } catch {
        return 'update';
    }
}


export async function removeField(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { entity, name, bundle } = params;
    const bundleHid = await findBundleHid(ctx, bundle);
    const entityFile = await findEntity(ctx, entity, bundleHid);
    if (!entityFile) {
        const problem = `Entity "${entity}" not found in bundle "${bundle}"`;
        if (skipsMissingTarget(problem)) { return; }
        throw new Error(problem);
    }

    const entityData = entityFile.data as EntityConfig;
    const fieldHid = entityData.fields?.[name];
    if (!fieldHid) {
        // End state already reached — a retried migration must find a no-op, not a wedge.
        consoleLog(`Field "${name}" already absent from entity "${entity}", skipping removal`);
        return;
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
        const problem = `Entity "${entity}" not found in bundle "${bundle}"`;
        if (skipsMissingTarget(problem)) { return; }
        throw new Error(problem);
    }

    const entityData = entityFile.data as EntityConfig;
    const fieldHid = entityData.fields?.[from];
    if (!fieldHid) {
        // Already renamed — a retried migration lands here after its first run moved the key. Only
        // when the target key is absent too did this rename never have anything to work on.
        if (entityData.fields?.[to]) {
            consoleLog(`Field "${from}" already renamed to "${to}" on entity "${entity}", skipping`);
            return;
        }
        const problem = `Field "${from}" not found on entity "${entity}"`;
        if (skipsMissingTarget(problem)) { return; }
        throw new Error(problem);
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
        if (label) { fieldFile.data.label = label; }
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
        const problem = `Entity "${entity}" not found in bundle "${bundle}"`;
        if (skipsMissingTarget(problem)) { return; }
        throw new Error(problem);
    }

    const entityData = entityFile.data as EntityConfig;
    const fieldHid = entityData.fields?.[name];
    if (!fieldHid) {
        const problem = `Field "${name}" not found on entity "${entity}"`;
        if (skipsMissingTarget(problem)) { return; }
        throw new Error(problem);
    }

    const fieldFile = await ctx.fileAdapter.findFile<FieldConfig>(
        ctx.configurationsPath,
        { type: 'field', _hid: fieldHid },
    );
    if (!fieldFile) {
        throw new Error(`Field file not found for "${name}" (_hid: ${fieldHid})`);
    }

    // The end state is already there — a deployed configuration lands before its history replays
    // here. Changing again would mint a new field hid for nothing and orphan every reference.
    if (fieldFile.data.fieldType === to) {
        consoleLog(`Field "${name}" already has type "${to}", skipping`);
        return;
    }

    if (from && fieldFile.data.fieldType !== from) {
        throw new Error(
            `Expected field "${name}" to have type "${from}" but found "${fieldFile.data.fieldType}"`,
        );
    }

    const newHid = generateNewId(fieldTypeOf(String(to))).toString();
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

    // The same tolerance as below, one level up: a delivery may introduce the bundle itself.
    let bundleHid: string;
    try {
        bundleHid = await findBundleHid(ctx, bundle);
    } catch {
        consoleLog(`Bundle "${bundle}" not configured yet — the delivered configuration carries its state, skipping config-side default`);
        return;
    }

    const entityFile = await findEntity(ctx, entity, bundleHid);

    // Tolerant of a target that is not there yet, because an update runs its migrations *before*
    // the new configuration: a backfill for a field the new version introduces finds no yml to
    // write the default into — and does not need one, since the shipped field file carries its own
    // default. The data half (the Mongo adapter) does its work regardless of yml.
    if (!entityFile) {
        consoleLog(`Entity "${entity}" not in bundle "${bundle}" yet — the delivered configuration carries its state, skipping config-side default`);
        return;
    }

    const entityData = entityFile.data as EntityConfig;
    const fieldHid = entityData.fields?.[name];
    if (!fieldHid) {
        consoleLog(`Field "${name}" not on entity "${entity}" yet — the delivered configuration carries its default, skipping config-side default`);
        return;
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
