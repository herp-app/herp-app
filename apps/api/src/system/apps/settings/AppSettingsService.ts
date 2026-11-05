import type { IAppOwnSettings, IAppSettingsUpdate, IAppSettingsView } from 'herp-types';
import type App from '../model/App.js';
import type { IValues } from '../../fields/BaseCollection.js';
import type { ISchema, ISchemaValidationOptions } from '../../schemas/ISchema.js';
import { APP_SETTINGS_TYPE } from 'herp-types';
import _ from 'lodash';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import ValidationError from '../../schemas/ValidationError.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import { populateSchemaWidgets } from '../../schemas/SchemaUtils.js';
import AppError from '../AppError.js';
import { appOwnedHid } from '../model/appOwnedHid.js';
import AppSettingsSchema, { type AppSettings } from './AppSettingsSchema.js';

/**
 * @file The values of app settings, `system/apps/<name>.appSettings.yml`: the app owns the schema
 * (on its record), the administrator the values. A read builds the stored document, raw so a
 * `{{config()}}` text stays literal, through AppSettingsSchema in saveRead; a save builds the sent
 * values in create + strict and writes the whole document, the last write wins. A stored document
 * that does not fit is shown to the admin as stored, with its path and rule, and refused to the app.
 * Written outside MigrationService, like `persistApp`: these are values an admin types, not structure.
 */

/** The admin view as the API builds it — field definitions in the API's own shape. */
export type IAppSettingsViewData = Omit<IAppSettingsView, 'schema'> & { schema: ISchema };

/** Where the settings documents are read and written: the registered type's store (raw, `system/apps`). */
const settingsStore = () => ConfigTypeRegistry.getInstance().store(APP_SETTINGS_TYPE);

/** The path of a misfit inside the values and the rule it breaks — no field type a setting can be quotes the value in its rule. */
function misfitOf(error: ValidationError): string {
    const path = error.path[0] === 'values' ? error.path.slice(1) : error.path;
    return `${path.join('.') || 'values'}: ${error.errorText}`;
}

class AppSettingsService {
    private static _instance: AppSettingsService;

    public static getInstance(): AppSettingsService {
        if (!AppSettingsService._instance) {
            AppSettingsService._instance = new AppSettingsService();
        }
        return AppSettingsService._instance;
    }

    /**
     * The app's settings document as the app and server code read it: the stored values with
     * defaults filled. Fails closed — an AppError (badData) and one warning by path — when the
     * stored values do not fit the schema.
     */
    public async read(app: App): Promise<AppSettings> {
        const read = await this._read(app);
        if ('settings' in read) {
            return read.settings;
        }
        SystemLogMessageService.getInstance().log({
            message: `The stored settings of app "${app.name}" do not fit its settings schema — the app gets none until an administrator saves them`,
            variant: 'warning',
            source: 'server',
            category: 'administration',
            readableOnUi: false,
            details: read.misfit,
        });
        throw new AppError('badData', `The stored settings do not fit the settings schema (${read.misfit}) — an administrator has to save them again`);
    }

    /** What the app itself reads — see {@link read}. */
    public async ownSettings(app: App): Promise<IAppOwnSettings> {
        return { values: (await this.read(app)).values.values ?? {} };
    }

    /**
     * What the admin form reads: the schema with widgets populated and the values read as the app
     * reads them — or, when they do not fit, the values as stored and the path and rule they break.
     */
    public async view(app: App): Promise<IAppSettingsViewData> {
        const schema = await populateSchemaWidgets((app.values.settingsSchema?.fields ?? {}) as unknown as ISchema);
        const read = await this._read(app);
        return 'settings' in read
            ? { schema, values: read.settings.values.values ?? {} }
            : { schema, values: _.isPlainObject(read.stored) ? read.stored as Record<string, unknown> : {}, error: read.misfit };
    }

    /** Save the values an admin entered: the whole document, built in create + strict, written once. */
    public async save(app: App, update: IAppSettingsUpdate): Promise<IAppSettingsViewData> {
        if (!app.values.settingsSchema) {
            throw new AppError('badData', `The app "${app.name}" declares no settings`);
        }
        // The form's own bookkeeping, not a setting.
        const values = _.omit(update.values, '_hid');
        // A setting the admin emptied comes as null: it is left out, so its default applies again.
        const built = this._build(app, values, { validationMode: ValidationMode.create, strict: true, nullEmpties: true });
        await settingsStore().write({ ...built.values });
        return this.view(app);
    }

    /**
     * The app's record is going: its settings go with it, soft-deleted like the record so the
     * history keeps them. An uninstall keeps them — a reinstall finds what the admin had set.
     */
    public async removeApp(app: App): Promise<void> {
        const stored = await this._stored(app);
        if (stored) {
            await settingsStore().write({ ...stored, ...this._envelope(app), deleted: true });
        }
    }

    /** The document's identity, from the app record — a stored one is never trusted. */
    private _envelope(app: App): IValues {
        const appHid = app._hid.toString();
        return { _hid: appOwnedHid('AppSettings', appHid), type: APP_SETTINGS_TYPE, bundle: app.bundle.toString(), name: app.name, app: appHid };
    }

    /** `values` built as the app's settings document. An app without a schema has no values. */
    private _build(app: App, values: unknown, options: ISchemaValidationOptions): AppSettings {
        const settings = app.values.settingsSchema;
        return new AppSettingsSchema(settings).build({ ...this._envelope(app), values: settings ? values ?? {} : {} }, undefined, options);
    }

    /** The stored document read through the app's settings schema — or the stored values and why they do not fit. */
    private async _read(app: App): Promise<{ settings: AppSettings } | { stored: unknown; misfit: string }> {
        const stored = (await this._stored(app))?.values;
        try {
            return { settings: this._build(app, stored, { validationMode: ValidationMode.saveRead }) };
        } catch (e) {
            if (!(e instanceof ValidationError)) {
                throw e;
            }
            return { stored, misfit: misfitOf(e) };
        }
    }

    /** The stored document of an app, raw as it lies on disk. */
    private async _stored(app: App): Promise<IValues | undefined> {
        const appHid = app._hid.toString();
        const documents = await settingsStore().readAll(APP_SETTINGS_TYPE);
        return documents.find((document) => String(document.app ?? '') === appHid && document.deleted !== true);
    }
}

export default AppSettingsService;
