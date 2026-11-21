import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import { generateNewId } from '../utils/idProvider/IdProvider.js';
import { consoleLog } from '../utils/helper.js';
import { pluralizeType } from '../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext, EntityFile, FieldConfig } from '../migrations/configOperations/types.js';
import type { IMigrationOperationParams } from 'herp-types';
import { fieldTypeOf } from 'herp-types';
import { deliveryModeOf, missingDockTarget } from '../configTypes/keyRules.js';
import { writeEntityBack } from '../entities/entityFiles.js';
import { deliveredFieldParams } from './fieldDelivery.js';

/**
 * @file The field ymls as files: write a standalone field yml and dock a field into the yml of an
 * entity, with the params a field writer never copies into a field yml.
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


export async function addFieldToEntity(
    ctx: ConfigOperationContext,
    entityFile: EntityFile,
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
