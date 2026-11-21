import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import type { FileData } from '../../../adapters/FileAdapter.js';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { pluralizeType } from '../../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext, BundleConfig, EntityConfig, FieldConfig } from './types.js';
import type { ConfigChangeKind, IMigrationOperationParams } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import { deliveryModeOf, missingDockTarget } from '../../configTypes/keyRules.js';
import { deliveredFieldParams } from './fieldDelivery.js';

/**
 * @file Shared helpers of the config migration writers: bundle and entity lookup, the entity and
 * field file writers and the change detection the generic `ensure*` operations share.
 */


/**
 * Operation params a field writer never copies into a field yml: the ones it maps or resolves
 * itself, and `_sourcePath` — the migration file the executor hands every operation (so a
 * `databaseScript` finds its module), which says where an operation came from and is no part of
 * the field — like `delivery`, which says how an operation of a delivery is applied. The change
 * detector skips the same keys, so it never reports what is not written.
 */
export const FIELD_EXCLUDE_KEYS: ReadonlySet<string> = new Set([
    'entity', 'name', 'bundle', 'bundleHid', 'fieldType', 'label',
    'optional', 'default', '_hid', 'type', '_sourcePath', 'delivery',
]);


export async function findBundleHid(ctx: ConfigOperationContext, bundleName: string): Promise<string> {
    const bundleFile = await ctx.fileAdapter.findFile<BundleConfig>(
        ctx.configurationsPath,
        { type: 'bundle', name: bundleName },
    );
    if (!bundleFile) {
        throw new Error(`Bundle "${bundleName}" not found`);
    }
    return bundleFile.data._hid;
}


export async function ensureBundleExists(ctx: ConfigOperationContext, bundleName: string, bundleHid?: string): Promise<string> {
    const bundleFile = await ctx.fileAdapter.findFile<BundleConfig>(
        ctx.configurationsPath,
        { type: 'bundle', name: bundleName },
    );

    if (bundleFile) { return bundleFile.data._hid; }

    const hid = bundleHid || generateNewId('Bundle').toString();
    const bundleData: BundleConfig = {
        _hid: hid,
        type: 'bundle',
        name: bundleName,
        label: bundleName,
    };

    const bundleDirPath = Path.join(ctx.configurationsPath, bundleName);
    await Fs.promises.mkdir(bundleDirPath, { recursive: true });

    const filePath = Path.join(bundleDirPath, `${bundleName}.bundle.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(bundleData));
    consoleLog(`Created bundle "${bundleName}"`);

    return hid;
}


export async function findEntity(ctx: ConfigOperationContext, entityName: string, bundleHid: string): Promise<FileData<EntityConfig> | null> {
    return ctx.fileAdapter.findFile<EntityConfig>(
        ctx.configurationsPath,
        { type: 'entity', name: entityName, bundle: bundleHid },
    );
}


export async function createEntityFile(
    ctx: ConfigOperationContext,
    name: string,
    bundleName: string,
    bundleHid: string,
    label: string,
    description?: string,
    entityHid?: string,
    /** The entity's remaining configuration keys, already filtered by the caller. */
    extraValues?: Record<string, unknown>,
): Promise<void> {
    const hid = entityHid || generateNewId('Entity').toString();
    const entityData: EntityConfig = {
        _hid: hid,
        type: 'entity',
        bundle: bundleHid,
        name,
        label,
        fields: {},
    };
    if (description) { entityData.description = description; }
    for (const [key, value] of Object.entries(extraValues ?? {})) {
        entityData[key] = value;
    }

    const dirPath = Path.join(ctx.configurationsPath, bundleName, pluralizeType('entity'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.entity.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(entityData));
    consoleLog(`Created entity "${name}" in bundle "${bundleName}"`);
}


export async function writeEntityBack(ctx: ConfigOperationContext, entityFile: FileData<EntityConfig>): Promise<void> {
    await ctx.fileAdapter.writeFile(
        entityFile.data,
        entityFile.path,
        entityFile.filename,
        entityFile.fileFormat,
        ['bundle', 'name', 'type'],
    );
}


export async function ensureStandaloneField(
    ctx: ConfigOperationContext,
    fieldName: string,
    fieldType: string,
    bundleName: string,
    bundleHid: string,
    label: string,
    params: IMigrationOperationParams,
): Promise<void> {
    const existingField = await ctx.fileAdapter.findFile<FieldConfig>(
        ctx.configurationsPath,
        { type: 'field', _hid: params._hid as string },
    );

    const delivery = deliveryModeOf(params);
    if (existingField) {
        const data = existingField.data;
        // A delivery merges the field's lists and keeps the keys that belong to the instance; a
        // dock writes its list entries only (fieldDelivery).
        const sent = delivery ? deliveredFieldParams(data, params, delivery) : params;
        if (delivery !== 'dock') {
            if (fieldType !== undefined) { data.fieldType = fieldType; }
            if (label !== undefined) { data.label = label; }
        }
        if (sent.optional !== undefined) { data.optional = sent.optional; }
        if (sent.default !== undefined) { data.defaultValue = sent.default; }
        for (const [key, value] of Object.entries(sent)) {
            if (!FIELD_EXCLUDE_KEYS.has(key)) {
                data[key] = value;
            }
        }
        // A yml an older core wrote from a migration file may still carry its `_sourcePath`. The
        // update drops it, as every write outside a migration file did while the key was copied
        // (the executor's `_sourcePath: undefined` replaced it), instead of keeping it for good.
        delete data._sourcePath;
        await ctx.fileAdapter.writeFile(
            data,
            existingField.path,
            existingField.filename,
            existingField.fileFormat,
            ['_hid', 'type'],
        );
        consoleLog(`Updated field "${fieldName}"`);
        return;
    }

    if (delivery === 'dock') {
        throw new Error(missingDockTarget('Field', `${fieldName} (${String(params._hid)})`, bundleName));
    }

    // The hid missed, but the NAME may still be taken: the file below is written by name, and in a
    // shared bundle a different field under the same name — the operator's, or another app's —
    // would be silently replaced, leaving every entity that references the old hid dangling.
    const collision = await ctx.fileAdapter.findFile<FieldConfig>(
        ctx.configurationsPath,
        { type: 'field', name: fieldName, bundle: bundleHid },
    );
    if (collision) {
        throw new Error(
            `Field "${fieldName}" already exists in bundle "${bundleName}" under a different id `
            + `(${collision.data._hid} vs ${String(params._hid)}) — refusing to overwrite it`,
        );
    }

    const fieldHid = (params._hid as string) || generateNewId(fieldTypeOf(fieldType)).toString();
    const fieldData: FieldConfig = {
        _hid: fieldHid,
        type: 'field',
        fieldType,
        bundle: bundleHid,
        name: fieldName,
        label,
    };
    if (params.optional !== undefined) { fieldData.optional = params.optional; }
    if (params.default !== undefined) { fieldData.defaultValue = params.default; }
    for (const [key, value] of Object.entries(params)) {
        if (!FIELD_EXCLUDE_KEYS.has(key)) {
            fieldData[key] = value;
        }
    }

    const fieldDir = Path.join(ctx.configurationsPath, bundleName, pluralizeType('field'));
    await Fs.promises.mkdir(fieldDir, { recursive: true });

    const fieldFilePath = Path.join(fieldDir, `${fieldName}.field.yml`);
    await Fs.promises.writeFile(fieldFilePath, yaml.dump(fieldData));
    consoleLog(`Created standalone field "${fieldName}" in bundle "${bundleName}"`);
}


/**
 * Shared change detection for generic ensure* operations (form, view, display, etc.).
 *
 * Answers what the operation would *do* rather than merely whether it would do something. The
 * distinction is the whole point of a review: an operator looking at an update wants to see the two
 * or three objects that actually change, and telling "creates" from "rewrites" from "nothing" is
 * what turns a list of everything a package contains into that.
 *
 * The fields listed are the ones the matching `ensureX` writes — they have to stay in step, or this
 * reports "unchanged" for a difference that is then written anyway.
 */
export async function configChangeKind(
    ctx: ConfigOperationContext,
    type: string,
    params: IMigrationOperationParams,
    fields: string[],
): Promise<ConfigChangeKind> {
    let bundleHid: string;
    try {
        bundleHid = type === 'bundle'
            ? ''
            : (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return 'create'; // Bundle not found → nothing of this exists yet
    }

    const identifiers = type === 'bundle'
        ? { type, name: params.name }
        : { type, name: params.name, bundle: bundleHid };

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        identifiers,
    );

    if (!existing) { return 'create'; }

    return storedChangeKind(existing.data as Record<string, unknown>, params, fields);
}

/**
 * Whether the params would change a stored document, over the given keys: the comparison of
 * {@link configChangeKind} for a caller that already holds the document, so it is not searched a
 * second time.
 */
export function storedChangeKind(data: Readonly<Record<string, unknown>>, params: IMigrationOperationParams, fields: ReadonlyArray<string>): 'update' | 'unchanged' {
    for (const field of fields) {
        if (params[field] !== undefined && !_.isEqual(data[field], params[field])) {
            // A cleared value and an absent key mean the same thing: the writers delete the yml
            // key when a value is cleared, so this pairing reported as "update" would produce a
            // fresh no-op migration on every single save, forever.
            if (data[field] === undefined && isClearedValue(params[field])) {
                continue;
            }
            return 'update';
        }
    }

    return 'unchanged';
}

/** Empty in every shape a designer payload clears to — the values whose yml key a writer deletes. */
function isClearedValue(value: unknown): boolean {
    return value === null
        || value === ''
        || (Array.isArray(value) && value.length === 0)
        || (_.isPlainObject(value) && Object.keys(value as object).length === 0);
}


export async function addFieldToEntity(
    ctx: ConfigOperationContext,
    entityFile: FileData<EntityConfig>,
    fieldName: string,
    fieldType: string,
    bundleName: string,
    bundleHid: string,
    label: string,
    params: IMigrationOperationParams,
): Promise<void> {
    const existingField = await ctx.fileAdapter.findFile<FieldConfig>(
        ctx.configurationsPath,
        { type: 'field', name: fieldName, bundle: bundleHid },
    );

    let fieldHid: string;

    if (existingField) {
        fieldHid = existingField.data._hid;
    } else {
        fieldHid = (params._hid as string) || generateNewId(fieldTypeOf(fieldType)).toString();

        const fieldData: FieldConfig = {
            _hid: fieldHid,
            type: 'field',
            fieldType,
            bundle: bundleHid,
            name: fieldName,
            label,
        };
        if (params.optional !== undefined) { fieldData.optional = params.optional; }
        if (params.default !== undefined) { fieldData.defaultValue = params.default; }
        for (const [key, value] of Object.entries(params)) {
            if (!FIELD_EXCLUDE_KEYS.has(key)) {
                fieldData[key] = value;
            }
        }

        const fieldDir = Path.join(ctx.configurationsPath, bundleName, pluralizeType('field'));
        await Fs.promises.mkdir(fieldDir, { recursive: true });

        const fieldFilePath = Path.join(fieldDir, `${fieldName}.field.yml`);
        await Fs.promises.writeFile(fieldFilePath, yaml.dump(fieldData));
    }

    const entityData = entityFile.data;
    if (!entityData.fields) { entityData.fields = {}; }
    entityData.fields[fieldName] = fieldHid;
    await writeEntityBack(ctx, entityFile);

    consoleLog(`Added field "${fieldName}" (${fieldType}) to entity "${entityData.name}"`);
}
