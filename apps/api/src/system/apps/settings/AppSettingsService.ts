import type { IAppOwnSettings, IAppSettingsUpdate, IAppSettingsView } from 'herp-types';
import type App from '../model/App.js';
import type { IValues } from '../../fields/BaseCollection.js';
import type { ISchema, ISchemaValidationOptions } from '../../schemas/ISchema.js';
import { APP_SETTINGS_TYPE } from 'herp-types';
import _ from 'lodash';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import ValidationError, { ValidationErrorType } from '../../schemas/ValidationError.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import { populateSchemaWidgets } from '../../schemas/SchemaUtils.js';
import SecretService from '../../secrets/SecretService.js';
import { SecretStoreError } from '../../secrets/ISecretStore.js';
import { applySecretOperations, assertSecretsWritable, attachSecretStatuses, collectSecretOperations, secretFields } from '../../secrets/contentSecrets.js';
import type { ISecretOperationAt } from '../../secrets/contentSecrets.js';
import AppError from '../AppError.js';
import { appOwnedHid } from '../model/appOwnedHid.js';
import AppSettingsSchema, { type AppSettings } from './AppSettingsSchema.js';
import { notifySettingsChanged } from './notifySettingsChanged.js';
import { mayHaveSecretSettings } from './settingsSchema.js';

/**
 * @file The values of app settings, `system/apps/<name>.appSettings.yml`: the app owns the schema
 * (on its record), the administrator the values. A read builds the stored document, raw so a
 * `{{config()}}` text stays literal, through AppSettingsSchema in saveRead; a save builds the sent
 * values in create + strict and writes the whole document, the last write wins. A stored document
 * that does not fit is shown to the admin as stored, with its path and rule, and refused to the app.
 * Written outside MigrationService, like `persistApp`: these are values an admin types, not structure.
 *
 * A `secret` setting is never in the file. Its value lives in the secret store, owned by the
 * settings hid, at `values` and the setting's path. A save sets or clears it after the file is
 * written; sending its status or nothing keeps it. A document the save leaves out or empties takes
 * its secrets with it. The admin view shows only its status. Only the app's own read
 * (`ownSettings`) gets the plain value, and each reveal is logged with the app.
 *
 * An app the core does not run has secret settings only while the server config sets
 * `secrets.externalApps` (mayHaveSecretSettings). When the switch is turned off later, its stored
 * secrets stay in the store, but the app's own read leaves them out with one warning per app (again
 * only after the switch was on in between), the admin view shows them as not available, and a save
 * cannot set one. Turned on again, all works as before.
 *
 * After a save the running app is told with a signed call that carries no value
 * (notifySettingsChanged). This happens once the file is written, also when a secret fails after
 * that. The save does not wait for it and never fails because of it. A new settings schema needs no
 * such call. It comes only with an update or a redeploy, which starts the app again, and the app
 * reads its settings then.
 */

/** The admin view as the API builds it — field definitions in the API's own shape. */
export type IAppSettingsViewData = Omit<IAppSettingsView, 'schema'> & { schema: ISchema };

/** Where the settings documents are read and written: the registered type's store (raw, `system/apps`). */
const settingsStore = () => ConfigTypeRegistry.getInstance().store(APP_SETTINGS_TYPE);

/** What the admin view says at a secret setting the app cannot have now. */
const NOT_AVAILABLE = 'Not available: an app the core does not run gets secret settings only when the server config sets secrets.externalApps to true.';

/** The path of a misfit inside the values and the rule it breaks — no field type a setting can be quotes the value in its rule. */
function misfitOf(error: ValidationError): string {
    const path = error.path[0] === 'values' ? error.path.slice(1) : error.path;
    return `${path.join('.') || 'values'}: ${error.errorText}`;
}

class AppSettingsService {
    private static _instance: AppSettingsService;

    /**
     * The apps (by hid) already warned that they do not get their secret settings because the
     * switch is off. So a busy app does not fill the system log. An entry goes away when the
     * app reads while the switch is on again.
     */
    private readonly _warnedNoSecrets = new Set<string>();

    /**
     * @param _notify tells the running app that its settings were saved (see notifySettingsChanged).
     * A spec passes its own.
     */
    constructor(private readonly _notify: (app: App) => Promise<unknown> = notifySettingsChanged) {}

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
        const values = (await this.read(app)).values.values ?? {};
        await this._revealSecrets(app, values);
        return { values };
    }

    /**
     * What the admin form reads: the schema with widgets populated and the values read as the app
     * reads them — or, when they do not fit, the values as stored and the path and rule they break.
     */
    public async view(app: App): Promise<IAppSettingsViewData> {
        const schema = await populateSchemaWidgets((app.values.settingsSchema?.fields ?? {}) as unknown as ISchema);
        const read = await this._read(app);
        const values = 'settings' in read
            ? read.settings.values.values ?? {}
            : _.isPlainObject(read.stored) ? _.cloneDeep(read.stored as Record<string, unknown>) : {};
        // The status of each secret, in place of whatever the file holds at its key.
        const document = { _hid: this._envelope(app)._hid, values };
        const settingsSchema = new AppSettingsSchema(app.values.settingsSchema);
        await attachSecretStatuses(settingsSchema, [document]);
        if (!mayHaveSecretSettings(app)) {
            this._markNotAvailable(settingsSchema, schema, document);
        }
        const view = { schema, values: document.values ?? {} };
        return 'settings' in read ? view : { ...view, error: read.misfit };
    }

    /**
     * Marks each secret setting in the admin view as not available: the field disabled and optional
     * with a note, and its status taken out of the values. So the form shows an empty locked field,
     * and a save sends nothing for it, which keeps the stored value. `schema` is the view's own copy.
     */
    private _markNotAvailable(settingsSchema: AppSettingsSchema, schema: ISchema, document: IValues): void {
        for (const field of secretFields(settingsSchema).filter((entry) => !entry.inList)) {
            const stored = _.get(document, field.path) !== undefined;
            _.unset(document, field.path);
            // The path is `values`, then a key per level, with the sub-fields of a document in `fields`.
            const definitionPath = field.path.slice(1).flatMap((key, index) => index === 0 ? [key] : ['fields', key]);
            const definition: unknown = _.get(schema, definitionPath);
            if (!_.isPlainObject(definition)) {
                continue;
            }
            const current = definition as Record<string, unknown>;
            const options = _.isPlainObject(current.options) ? current.options as Record<string, unknown> : {};
            _.set(schema, definitionPath, {
                ...current,
                options: { ...options, disabled: true },
                optional: true,
                description: stored ? `${NOT_AVAILABLE} A value is stored and kept.` : NOT_AVAILABLE,
            });
        }
    }

    /**
     * Save the values an admin entered: the whole document, built in create + strict, written once.
     * The secret operations run after the file is written. `actor` names who saved, for the audit
     * of the secrets.
     */
    public async save(app: App, update: IAppSettingsUpdate, actor = 'system'): Promise<IAppSettingsViewData> {
        if (!app.values.settingsSchema) {
            throw new AppError('badData', `The app "${app.name}" declares no settings`);
        }
        // The form's own bookkeeping, not a setting.
        const values = _.omit(update.values, '_hid');
        const schema = new AppSettingsSchema(app.values.settingsSchema);
        const operations = collectSecretOperations(schema, { values });
        const secretsAllowed = mayHaveSecretSettings(app);
        if (!secretsAllowed && operations.some((entry) => entry.operation.$secret === 'set')) {
            throw new AppError('badData', `The app "${app.name}" is not run by the core, so a secret setting can only be set when the server config sets secrets.externalApps to true`);
        }
        const stored = await this._storedSecrets(app, schema);
        // A secret the app cannot have now is not required: it must not block the other settings.
        if (secretsAllowed) {
            this._assertRequiredSecrets(schema, values, operations, stored);
        }
        await assertSecretsWritable(operations);
        // A setting the admin emptied comes as null: it is left out, so its default applies again.
        const built = this._build(app, values, { validationMode: ValidationMode.create, strict: true, nullEmpties: true });
        await settingsStore().write({ ...built.values });
        try {
            const builtValues = _.isPlainObject(built.values.values) ? built.values.values as Record<string, unknown> : {};
            await applySecretOperations(String(built.values._hid), this._withoutOrphans(schema, builtValues, operations, stored), actor);
        } finally {
            // The file is written now. Also when a secret fails after it, the other values did
            // change, so the app is told in any case.
            this._tellApp(app);
        }
        return this.view(app);
    }

    /**
     * Tell the running app that its settings changed, without waiting. The admin gets the answer of
     * the save at once, also when the app is slow or offline. The notifier logs what went wrong
     * itself. So nothing here can fail the save.
     */
    private _tellApp(app: App): void {
        try {
            this._notify(app).catch(() => undefined);
        } catch {
            // A notifier that throws at once is as harmless as one that rejects.
        }
    }

    /**
     * The app's record is going: its settings go with it, soft-deleted like the record so the
     * history keeps them. Its secrets are removed for good. An uninstall keeps both — a reinstall
     * finds what the admin had set.
     */
    public async removeApp(app: App): Promise<void> {
        try {
            const stored = await this._stored(app);
            if (stored) {
                await settingsStore().write({ ...stored, ...this._envelope(app), deleted: true });
            }
        } finally {
            // A secret has no history to keep: it goes now, also when the document could not be
            // written. The record is gone then, and nothing could clear the secrets later. Also for
            // an app the core does not run: it may have some from a time the switch was on.
            await SecretService.getInstance().clearOwner(String(this._envelope(app)._hid), 'system');
        }
    }

    /** The paths (`values/smb/password`) of the secrets stored for the app's settings. None for a schema without secrets. */
    private async _storedSecrets(app: App, schema: AppSettingsSchema): Promise<ReadonlySet<string>> {
        if (secretFields(schema).length === 0) {
            return new Set<string>();
        }
        const owner = String(this._envelope(app)._hid);
        const statuses = (await SecretService.getInstance().statuses([owner])).get(owner);
        return new Set<string>(statuses?.keys() ?? []);
    }

    /**
     * The operations of a save, and a clear for each stored secret whose document the built values
     * leave out. Without it, that secret would stay in the store, and the next view would show its
     * status inside a document that is not there. A form saved as read would then miss the other
     * values of that document.
     */
    private _withoutOrphans(schema: AppSettingsSchema, values: Record<string, unknown>, operations: ReadonlyArray<ISecretOperationAt>, stored: ReadonlySet<string>): Array<ISecretOperationAt> {
        const orphans = secretFields(schema).filter((field) => {
            const parent = field.path.slice(1, -1);
            return !field.inList && parent.length > 0 && !_.isPlainObject(_.get(values, parent));
        });
        const isOrphan = (path: ReadonlyArray<string>) => orphans.some((field) => _.isEqual(field.path, path));
        const clears = orphans
            .filter((field) => stored.has(field.path.join('/')))
            .map((field): ISecretOperationAt => ({ path: field.path, operation: { $secret: 'clear' } }));
        return [...operations.filter((entry) => !isOrphan(entry.path)), ...clears];
    }

    /**
     * A secret setting that is not optional needs a value after the save: one this save sets, or
     * one that is stored and not cleared. A secret inside a document the values leave out is not
     * needed.
     */
    private _assertRequiredSecrets(schema: AppSettingsSchema, values: Record<string, unknown>, operations: ReadonlyArray<ISecretOperationAt>, stored: ReadonlySet<string>): void {
        const required = secretFields(schema).filter((field) => !field.optional && !field.inList);
        for (const field of required) {
            const parent = field.path.slice(1, -1);
            if (parent.length > 0 && (_.get(values, parent) === undefined || _.get(values, parent) === null)) {
                continue;
            }
            const operation = operations.find((entry) => _.isEqual(entry.path, field.path))?.operation;
            const kept = operation === undefined && stored.has(field.path.join('/'));
            if (operation?.$secret !== 'set' && !kept) {
                throw new ValidationError({ path: field.path, type: ValidationErrorType.required, message: 'A value is required' });
            }
        }
    }

    /**
     * Puts the plain value of each stored secret into the values the app reads, revealed to the
     * app. Only for an app that may have secret settings (mayHaveSecretSettings). Any other app
     * gets none, with one warning per app until the switch is on again. A secret inside a document
     * the values leave out stays out. A secret that cannot be read stays out too, with a warning.
     */
    private async _revealSecrets(app: App, values: Record<string, unknown>): Promise<void> {
        if (!app.values.settingsSchema) {
            return;
        }
        const fields = secretFields(new AppSettingsSchema(app.values.settingsSchema)).filter((field) => !field.inList);
        if (fields.length === 0) {
            return;
        }
        const appHid = app._hid.toString();
        if (!mayHaveSecretSettings(app)) {
            if (!this._warnedNoSecrets.has(appHid)) {
                this._warnedNoSecrets.add(appHid);
                SystemLogMessageService.getInstance().log({
                    message: `App "${app.name}" is not run by the core and secrets.externalApps is off, so it does not get its secret settings. Stored values stay stored. Set secrets.externalApps to true in the server config to hand them out again. This warning comes once per app until the switch is on again.`,
                    variant: 'warning',
                    source: 'server',
                    category: 'secret',
                    readableOnUi: false,
                });
            }
            return;
        }
        this._warnedNoSecrets.delete(appHid);
        const owner = String(this._envelope(app)._hid);
        for (const field of fields) {
            const parent = field.path.slice(1, -1);
            if (parent.length > 0 && !_.isPlainObject(_.get(values, parent))) {
                continue;
            }
            try {
                const value = await SecretService.getInstance().reveal({ owner, path: field.path }, app._hid.toString());
                if (value !== undefined) {
                    _.set(values, field.path.slice(1), value);
                }
            } catch (e) {
                if (!(e instanceof SecretStoreError)) {
                    throw e;
                }
                SystemLogMessageService.getInstance().log({
                    message: `The secret setting ${field.path.slice(1).join('.')} of app "${app.name}" cannot be read, so the app does not get it: ${e.message}`,
                    variant: 'warning',
                    source: 'server',
                    category: 'secret',
                    readableOnUi: false,
                });
            }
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
