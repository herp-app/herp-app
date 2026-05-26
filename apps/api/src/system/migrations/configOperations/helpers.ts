import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import type { FileData } from '../../../adapters/FileAdapter.js';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { pluralizeType } from '../../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext, BundleConfig, EntityConfig, FieldConfig } from './types.js';
import type { IMigrationOperationParams } from 'herp-types';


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
 * Compares the given params against the existing config file on disk.
 * Returns true if any of the listed fields would change, or if the config doesn't exist yet.
 */
export async function configHasChanges(
    ctx: ConfigOperationContext,
    type: string,
    params: IMigrationOperationParams,
    fields: string[],
): Promise<boolean> {
    let bundleHid: string;
    try {
        bundleHid = type === 'bundle'
            ? ''
            : (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return true; // Bundle not found → would create
    }

    const identifiers = type === 'bundle'
        ? { type, name: params.name }
        : { type, name: params.name, bundle: bundleHid };

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        identifiers,
    );

    if (!existing) return true; // Would create new config

    const data = existing.data as Record<string, unknown>;
    for (const field of fields) {
        if (params[field] !== undefined && !_.isEqual(data[field], params[field])) {
            return true;
        }
    }

    return false;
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
