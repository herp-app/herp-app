import type { IAppSettingsSchema } from 'herp-types';
import { toHid } from 'herp-types';
import type AppService from '../AppService.js';
import type App from '../model/App.js';
import type { IFields } from '../../fields/fields/index.js';
import { createHash } from 'node:crypto';
import _ from 'lodash';
import ValidationError from '../../schemas/ValidationError.js';
import { getFieldInstance } from '../../fields/fields/index.js';
import AppError from '../AppError.js';

/**
 * @file The intake of an app's settings schema: the manifest's `settings` block turned into complete
 * field definitions once, when the core reads a package at install, update and redeploy, and the one
 * write that puts it on the app record. Every definition gets a hid derived from the app hid and its
 * path, its identity filled in, and is then built by its field class, which refuses what is malformed.
 * A block this core cannot use refuses the whole step.
 */

/** The field types a setting can be. */
const FIELD_TYPES = ['string', 'number', 'boolean', 'enumeration', 'date', 'document', 'block', 'multiple'];

/** The keys a manifest's definition may carry; the rest of a field definition is filled in here. */
const DEFINITION_KEYS = ['fieldType', 'label', 'description', 'optional', 'defaultValue', 'options', 'items', 'fields', 'defaultInputWidget', 'defaultDisplayWidget'];

/** A setting's key: it is a yml key, a form field name and an SDK property. */
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);

const refused = (path: string, reason: string): AppError => new AppError('badData', `settings: ${path}: ${reason}`);

/**
 * The hid of a setting: `Field.` and 24 hex characters of `sha256(appHid + "\0" + path)`. The same
 * in every installation and on every read, and different for every app.
 */
export function settingsFieldHid(appHid: string, path: string): string {
    return toHid('Field', createHash('sha256').update(`${appHid}\u0000${path}`).digest('hex').slice(0, 24));
}

/** One definition as a complete field definition, its items and sub-settings included — or the refusal. */
function normalise(key: string, definition: unknown, path: string, app: Pick<App, '_hid' | 'bundle'>, label = key): Record<string, unknown> {
    if (!KEY_PATTERN.test(key)) {
        throw refused(path, 'a key is a letter, then letters, digits or "_"');
    }
    if (!isPlainObject(definition)) {
        throw refused(path, 'it is not a field definition');
    }
    const unknownKey = Object.keys(definition).find((property) => !DEFINITION_KEYS.includes(property));
    if (unknownKey !== undefined) {
        throw refused(path, `"${unknownKey}" is not a key a setting takes`);
    }
    const fieldType = definition.fieldType;
    if (typeof fieldType !== 'string' || !FIELD_TYPES.includes(fieldType)) {
        throw refused(path, `the field type must be one of ${FIELD_TYPES.join(', ')}`);
    }
    // The enumeration field accepts a definition without choices, then throws a TypeError on every build.
    if (fieldType === 'enumeration' && !isPlainObject(definition.items)) {
        throw refused(path, 'an enumeration needs its choices as "items"');
    }

    const result: Record<string, unknown> = {
        _hid: settingsFieldHid(app._hid.toString(), path), type: 'field', bundle: app.bundle.toString(), name: key, label,
        ..._.cloneDeep(definition),
    };
    if (fieldType === 'multiple') {
        result.items = normalise(key, definition.items, `${path}.items`, app, String(result.label));
    }
    if ((fieldType === 'document' || fieldType === 'block') && isPlainObject(definition.fields)) {
        result.fields = _.mapValues(definition.fields, (sub, subKey) => normalise(subKey, sub, `${path}.${subKey}`, app));
    }

    try {
        getFieldInstance(result as unknown as IFields);
    } catch (e) {
        throw refused(path, e instanceof ValidationError ? e.errorText : e instanceof Error ? e.message : String(e));
    }
    return result;
}

/**
 * The settings schema a manifest's `settings` block declares, normalised — `undefined` when it
 * declares none. Throws an AppError (badData) naming the setting and the reason when the block
 * cannot be used.
 */
export function declaredSettingsSchema(block: unknown, app: Pick<App, '_hid' | 'bundle'>): IAppSettingsSchema | undefined {
    if (block === undefined || block === null) {
        return undefined;
    }
    if (!isPlainObject(block) || !isPlainObject(block.fields)) {
        throw refused('fields', 'the settings need their fields as a mapping');
    }
    const unknownKey = Object.keys(block).find((property) => property !== 'fields');
    if (unknownKey !== undefined) {
        throw refused(unknownKey, 'it is not a key the settings take');
    }
    const entries = Object.entries(block.fields);
    if (!entries.length) {
        return undefined;
    }
    const fields = Object.fromEntries(entries.map(([key, definition]) => [key, normalise(key, definition, key, app)]));
    return { fields } as unknown as IAppSettingsSchema;
}

/** Put a declared settings schema on the app record — `undefined` clears it; an unchanged one writes nothing. */
export async function putSettingsSchemaInForce(service: AppService, id: string, declared: IAppSettingsSchema | undefined): Promise<App> {
    const app = service.requireAppById(id);
    if (_.isEqual(app.values.settingsSchema ?? null, declared ?? null)) {
        return app;
    }
    return service.writeApp(app, { settingsSchema: declared ?? null });
}
