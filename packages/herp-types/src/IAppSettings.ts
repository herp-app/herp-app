import type { ISchema } from "./ISchema.js";

/**
 * @file The contract of app settings: the schema an app declares, the document the core keeps the
 * values in, and the shapes the admin and the app itself read and write them through.
 *
 * The app owns the schema: it ships it in its manifest, and the core keeps it on the app record
 * (`settingsSchema`). The administrator owns the values: they live in a document of their own
 * beside the record, `system/apps/<name>.appSettings.yml`, written by the core's settings service
 * alone, so they never reach a registration answer or an `App: read`.
 */

/** The configuration type the values of one app's settings are stored as. */
export const APP_SETTINGS_TYPE = "appSettings";

/** An app's settings schema as the core keeps it: the manifest's block as complete field definitions. */
export interface IAppSettingsSchema {
    /** The settings, by key; each hid is derived from the app hid and the setting's path. */
    fields: ISchema;
}

/** The body of `system/apps/<name>.appSettings.yml`. */
export interface IAppSettingsDocument {
    /** `AppSettings.<hex>`, derived from the app hid by the core. */
    _hid: string;
    type: typeof APP_SETTINGS_TYPE;
    bundle: string;
    name: string;
    /** The hid of the app these values belong to. */
    app: string;
    /** The values by setting key. */
    values?: Record<string, unknown>;
    /** Soft-deleted together with the app record. */
    deleted?: boolean;
}

/** What the admin settings form reads: `GET /api/apps/:id/settings`. */
export interface IAppSettingsView {
    /** The settings the form renders, widgets populated. */
    schema: ISchema;
    /** The values the form starts from: the stored ones with defaults filled, or the raw stored ones when they do not fit. */
    values: Record<string, unknown>;
    /** Why the stored values do not fit the schema: the setting's path and the rule, never the value. */
    error?: string;
}

/** What a save sends: `PUT /api/apps/:id/settings` — the whole document, not a patch. */
export interface IAppSettingsUpdate {
    values: Record<string, unknown>;
}

/** What an app reads about itself: `GET /api/apps/self/settings`. */
export interface IAppOwnSettings {
    /** The stored values with defaults filled. */
    values: Record<string, unknown>;
}
