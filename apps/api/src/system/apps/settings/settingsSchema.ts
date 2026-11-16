import type { IAppSettingsSchema } from 'herp-types';
import { toHid } from 'herp-types';
import type AppService from '../AppService.js';
import type App from '../model/App.js';
import type { IFields } from '../../fields/fields/index.js';
import { createHash } from 'node:crypto';
import _ from 'lodash';
import ValidationError from '../../schemas/ValidationError.js';
import { getFieldInstance } from '../../fields/fields/index.js';
import { getSecretsConfig } from '../../../serverconfig/index.js';
import AppError from '../AppError.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file The intake of an app's settings schema: the manifest's `settings` block turned into complete
 * field definitions once, when the core reads a package at install, update and redeploy, and the one
 * write that puts it on the app record. Every definition gets a hid derived from the app hid and its
 * path, its identity filled in, and is then built by its field class, which refuses what is malformed.
 * A block this core cannot use refuses the whole step. A `secret` setting keeps its value in the
 * secret store (AppSettingsService). Only an app the core runs can have one, because anyone can
 * register an app the core does not run and point it to another host. An admin who builds an own
 * app that cannot be managed allows it for such apps too with the server config switch
 * `secrets.externalApps` (mayHaveSecretSettings). A secret cannot be part of a
 * list, because list items have no fixed id to name the secret by. It cannot be part of a block
 * either, because a block value holds one branch only. A new schema cannot turn a secret setting of
 * the schema in force into another type (once a secret, always a secret).
 */

/** The field types a setting can be. */
const FIELD_TYPES = ['string', 'number', 'boolean', 'enumeration', 'date', 'document', 'block', 'multiple', 'secret'];

/** What the intake needs to know about the app that declares the settings: also its schema in force. */
type SettingsOwner = Pick<App, '_hid' | 'bundle' | 'managed' | 'values'>;

/** Where a setting sits: inside a list or inside a block, which both cannot hold a secret. */
interface IPlace {
    inList: boolean;
    inBlock: boolean;
}

/** The keys a manifest's definition may carry; the rest of a field definition is filled in here. */
const DEFINITION_KEYS = ['fieldType', 'label', 'description', 'optional', 'defaultValue', 'options', 'items', 'fields', 'defaultInputWidget', 'defaultDisplayWidget'];

/** A setting's key: it is a yml key, a form field name and an SDK property. */
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);

/**
 * Whether an app may have secret settings: an app the core runs always, any other app only while
 * the server config sets `secrets.externalApps`. Read anew on every call.
 */
export function mayHaveSecretSettings(app: Pick<App, 'managed'>): boolean {
    return !!app.managed || getSecretsConfig().externalApps;
}

/** Why an app may not have secret settings, with the switch that allows it. */
export const EXTERNAL_SECRETS_REFUSAL = 'only an app the core runs (a managed app) can have secret settings, unless the server config sets secrets.externalApps to true';

const refused = (path: string, reason: string): AppError => new AppError('badData', `settings: ${path}: ${reason}`);

/**
 * The hid of a setting: `Field.` and 24 hex characters of `sha256(appHid + "\0" + path)`. The same
 * in every installation and on every read, and different for every app.
 */
export function settingsFieldHid(appHid: string, path: string): string {
    return toHid('Field', createHash('sha256').update(`${appHid}\u0000${path}`).digest('hex').slice(0, 24));
}

/** One definition as a complete field definition, its items and sub-settings included — or the refusal. */
function normalise(key: string, definition: unknown, path: string, app: SettingsOwner, place: IPlace, label = key): Record<string, unknown> {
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
    if (fieldType === 'secret' && !mayHaveSecretSettings(app)) {
        throw refused(path, EXTERNAL_SECRETS_REFUSAL);
    }
    if (fieldType === 'secret' && place.inList) {
        throw refused(path, 'a secret cannot be part of a list');
    }
    // A block value holds one branch. The secret of a branch that is not chosen would stay in the store.
    if (fieldType === 'secret' && place.inBlock) {
        throw refused(path, 'a secret cannot be part of a block');
    }

    const result: Record<string, unknown> = {
        _hid: settingsFieldHid(app._hid.toString(), path), type: 'field', bundle: app.bundle.toString(), name: key, label,
        ..._.cloneDeep(definition),
    };
    if (fieldType === 'multiple') {
        result.items = normalise(key, definition.items, `${path}.items`, app, { ...place, inList: true }, String(result.label));
    }
    if ((fieldType === 'document' || fieldType === 'block') && isPlainObject(definition.fields)) {
        const inner = { ...place, inBlock: place.inBlock || fieldType === 'block' };
        result.fields = _.mapValues(definition.fields, (sub, subKey) => normalise(subKey, sub, `${path}.${subKey}`, app, inner));
    }

    try {
        getFieldInstance(result as unknown as IFields);
    } catch (e) {
        throw refused(path, e instanceof ValidationError ? e.errorText : errorMessage(e));
    }
    return result;
}

/** The paths (`smb.password`) of the secret settings in some settings fields, with their documents walked. */
function secretPaths(fields: unknown, prefix = ''): string[] {
    if (!isPlainObject(fields)) {
        return [];
    }
    return Object.entries(fields).flatMap(([key, definition]) => {
        if (!isPlainObject(definition)) {
            return [];
        }
        const path = `${prefix}${key}`;
        return definition.fieldType === 'secret' ? [path] : secretPaths(definition.fields, `${path}.`);
    });
}

/** The field type a setting has at a path (`smb.password`), or undefined when there is no setting there. */
function fieldTypeAt(fields: unknown, path: string): unknown {
    const [key, ...rest] = path.split('.');
    const definition = isPlainObject(fields) ? fields[key] : undefined;
    if (!isPlainObject(definition)) {
        return undefined;
    }
    return rest.length === 0 ? definition.fieldType : fieldTypeAt(definition.fields, rest.join('.'));
}

/**
 * Once a secret, always a secret (decision I): a new schema must not turn a secret setting of the
 * schema in force into another type. Else the admin would type the value into the yml, which is
 * in git, and the stored secret could not be reached any more. A schema that drops the setting is
 * fine, the app no longer asks for it.
 */
function assertSecretsStaySecret(fields: Record<string, unknown>, app: SettingsOwner): void {
    for (const path of secretPaths(app.values.settingsSchema?.fields)) {
        const fieldType = fieldTypeAt(fields, path);
        if (fieldType !== undefined && fieldType !== 'secret') {
            throw refused(path, 'it is a secret now, and a secret setting stays a secret');
        }
    }
}

/**
 * The settings schema a manifest's `settings` block declares, normalised — `undefined` when it
 * declares none. Throws an AppError (badData) naming the setting and the reason when the block
 * cannot be used.
 */
export function declaredSettingsSchema(block: unknown, app: SettingsOwner): IAppSettingsSchema | undefined {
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
    const fields = Object.fromEntries(entries.map(([key, definition]) => [key, normalise(key, definition, key, app, { inList: false, inBlock: false })]));
    assertSecretsStaySecret(fields, app);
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
