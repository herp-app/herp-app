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

/**
 * @file Shared helpers of the config migration operations: yml writing, bundle/entity lookup and
 * creation, standalone and entity fields, the generic change detection of ensure* operations, and
 * the optional-key writer that deletes a yml key when its value is cleared.
 */


export async function writeYaml(filePath: string, data: unknown): Promise<void> {
    await Fs.promises.mkdir(Path.dirname(filePath), { recursive: true });
    await Fs.promises.writeFile(filePath, yaml.dump(data));
}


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

    if (bundleFile) return bundleFile.data._hid;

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
    if (description) entityData.description = description;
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

    if (existingField) {
        const data = existingField.data;
        if (fieldType !== undefined) data.fieldType = fieldType;
        if (label !== undefined) data.label = label;
        if (params.optional !== undefined) data.optional = params.optional;
        if (params.default !== undefined) data.defaultValue = params.default;
        for (const [key, value] of Object.entries(params)) {
            if (!['entity', 'name', 'bundle', 'bundleHid', 'fieldType', 'label', 'optional', 'default', '_hid', 'type'].includes(key)) {
                data[key] = value;
            }
        }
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

    const fieldHid = (params._hid as string) || generateNewId(`Field__${fieldType}`).toString();
    const fieldData: FieldConfig = {
        _hid: fieldHid,
        type: 'field',
        fieldType,
        bundle: bundleHid,
        name: fieldName,
        label,
    };
    if (params.optional !== undefined) fieldData.optional = params.optional;
    if (params.default !== undefined) fieldData.defaultValue = params.default;
    for (const [key, value] of Object.entries(params)) {
        if (!['entity', 'name', 'bundle', 'bundleHid', 'fieldType', 'label', 'optional', 'default', '_hid', 'type'].includes(key)) {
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

    if (!existing) return 'create';

    const data = existing.data as Record<string, unknown>;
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
export function isClearedValue(value: unknown): boolean {
    return value === null
        || value === ''
        || (Array.isArray(value) && value.length === 0)
        || (_.isPlainObject(value) && Object.keys(value as object).length === 0);
}

/**
 * Writes one optional key of an existing yml document from the operation params: an absent
 * (`undefined`) param leaves the key as it is, a cleared one ({@link isClearedValue}) deletes it,
 * anything else is assigned. Pairs with `configChangeKind`, which treats cleared and absent alike.
 */
export function assignOptional(data: Record<string, unknown>, params: IMigrationOperationParams, key: string): void {
    const value = params[key];
    if (value === undefined) return;
    if (isClearedValue(value)) delete data[key];
    else data[key] = value;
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
        fieldHid = (params._hid as string) || generateNewId(`Field__${fieldType}`).toString();

        const fieldData: FieldConfig = {
            _hid: fieldHid,
            type: 'field',
            fieldType,
            bundle: bundleHid,
            name: fieldName,
            label,
        };
        if (params.optional !== undefined) fieldData.optional = params.optional;
        if (params.default !== undefined) fieldData.defaultValue = params.default;
        for (const [key, value] of Object.entries(params)) {
            if (!['entity', 'name', 'bundle', 'bundleHid', 'fieldType', 'label', 'optional', 'default', '_hid', 'type'].includes(key)) {
                fieldData[key] = value;
            }
        }

        const fieldDir = Path.join(ctx.configurationsPath, bundleName, pluralizeType('field'));
        await Fs.promises.mkdir(fieldDir, { recursive: true });

        const fieldFilePath = Path.join(fieldDir, `${fieldName}.field.yml`);
        await Fs.promises.writeFile(fieldFilePath, yaml.dump(fieldData));
    }

    const entityData = entityFile.data;
    if (!entityData.fields) entityData.fields = {};
    entityData.fields[fieldName] = fieldHid;
    await writeEntityBack(ctx, entityFile);

    consoleLog(`Added field "${fieldName}" (${fieldType}) to entity "${entityData.name}"`);
}
