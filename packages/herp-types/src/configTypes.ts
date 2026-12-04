import { FEATURE_HID_PREFIX, FEATURE_TYPE } from "./IFeature.js";

/**
 * @file The configuration types the core knows, as one table: yml type and hid prefix, where a
 * document is filed, the REST path it is fetched from by hid, whether migrations write it, whether
 * the Resolver links it, how a bundle capture treats it and what the web refetches when it changes.
 * The config-migration part of `MigrationAction` is derived from it. The table states today's
 * behaviour. Change a row only together with the code it describes, the config type registry in
 * `apps/api/src/system/configTypes/`.
 */


/**
 * Whether a hid of the type resolves: `true` = resolvable and populated into outputs; `'server'` =
 * resolvable by server code only, never populated into an output nor primed from a payload;
 * `false` = not resolvable.
 */
export type ConfigLinkable = true | 'server' | false;

/**
 * How a bundle capture treats a document of the type: `{ order }` = emitted as `ensure<Type>` at that
 * position among the document types; `'special'` = emitted by a step of its own (bundle, entity,
 * field); `'never'` = skipped on purpose, never shipped; `'unmapped'` = no emit mapping, so the
 * capture of a bundle holding one fails loud. A feature is a document type too, but a capture
 * emits it right after the bundle, ahead of the entity and field steps.
 */
export type ConfigCapture = { readonly order: number } | 'special' | 'never' | 'unmapped';

/**
 * Where a new document of the type is filed: below the folder of the bundle it belongs to (`''` =
 * that folder itself), or in a fixed folder below the configuration root. A document that belongs
 * to a feature is filed in the same folder, but below the folder of that feature:
 * `<bundle>/features/<feature name>/<folder>`. Documents are found by a recursive scan, so a
 * hand-filed document may live anywhere — this is where a writer puts one.
 */
export type ConfigTypeFolder = { readonly bundle: string } | { readonly root: string };

export interface IConfigTypeInfo {
    /** The yml `type`: the lower camel case of `prefix`. */
    type: string;
    /** The schema name, and the prefix of the type's hids (`<prefix>.<hex>`). */
    prefix: string;
    folder: ConfigTypeFolder;
    /** The list path below /api a document is fetched from by hid (`${restPath}/${hid}`); absent when none serves it by hid. */
    restPath?: string;
    /** Written through `ensure<Type>` / `remove<Type>` migration operations. */
    migration: boolean;
    linkable: ConfigLinkable;
    capture: ConfigCapture;
    /** The query families (REST list paths) the web refetches on a config event of the type. */
    liveRefresh: ReadonlyArray<string>;
}

/** The families a field or an entity change reaches: forms, displays and views embed the entity. */
const FIELD_CONSUMERS = ['/entities', '/fields', '/forms', '/displays', '/views'] as const;

export const CONFIG_TYPES = [
    // The web turns the bundle hid of an entity into the bundle name with the bundle list.
    { type: 'bundle', prefix: 'Bundle', folder: { bundle: '' }, restPath: '/bundles', migration: true, linkable: true, capture: 'special', liveRefresh: ['/bundles'] },
    { type: 'entity', prefix: 'Entity', folder: { bundle: 'entities' }, restPath: '/entities', migration: true, linkable: true, capture: 'special', liveRefresh: FIELD_CONSUMERS },
    // Field hids carry the field type: Field__<fieldType>.<hex>.
    { type: 'field', prefix: 'Field', folder: { bundle: 'fields' }, restPath: '/fields', migration: true, linkable: true, capture: 'special', liveRefresh: FIELD_CONSUMERS },
    // Menu components subscribe to their own changes.
    { type: 'menu', prefix: 'Menu', folder: { bundle: 'menus' }, restPath: '/menus', migration: true, linkable: true, capture: { order: 80 }, liveRefresh: [] },
    { type: 'persona', prefix: 'Persona', folder: { bundle: 'personas' }, restPath: '/personas', migration: true, linkable: true, capture: { order: 90 }, liveRefresh: ['/personas'] },
    { type: 'layout', prefix: 'Layout', folder: { bundle: 'layouts' }, restPath: '/layouts', migration: true, linkable: true, capture: { order: 20 }, liveRefresh: ['/layouts'] },
    // Filed with the layouts. Its own config event refetches nothing. The web looks up an event's
    // source by its exact type, not as a prefix of `layout`, and this row lists no collection.
    { type: 'layoutEmbedded', prefix: 'LayoutEmbedded', folder: { bundle: 'layouts' }, restPath: '/layouts/embedded', migration: true, linkable: true, capture: { order: 30 }, liveRefresh: [] },
    { type: 'form', prefix: 'Form', folder: { bundle: 'forms' }, restPath: '/forms', migration: true, linkable: true, capture: { order: 50 }, liveRefresh: ['/forms'] },
    { type: 'view', prefix: 'View', folder: { bundle: 'views' }, restPath: '/views', migration: true, linkable: true, capture: { order: 40 }, liveRefresh: ['/views'] },
    { type: 'display', prefix: 'Display', folder: { bundle: 'displays' }, restPath: '/displays', migration: true, linkable: true, capture: { order: 60 }, liveRefresh: ['/displays'] },
    { type: 'dashboard', prefix: 'Dashboard', folder: { bundle: 'dashboards' }, restPath: '/dashboards', migration: true, linkable: true, capture: { order: 70 }, liveRefresh: ['/dashboards'] },
    { type: 'assetType', prefix: 'AssetType', folder: { bundle: 'assetTypes' }, restPath: '/asset-types', migration: true, linkable: true, capture: { order: 110 }, liveRefresh: [] },
    { type: 'fieldWidgetType', prefix: 'FieldWidgetType', folder: { bundle: 'fieldWidgetTypes' }, restPath: '/fieldWidgets/types', migration: true, linkable: true, capture: { order: 10 }, liveRefresh: [] },
    { type: 'fieldWidget', prefix: 'FieldWidget', folder: { bundle: 'fieldWidgets' }, restPath: '/fieldWidgets', migration: true, linkable: true, capture: { order: 100 }, liveRefresh: [] },
    // Resolvable by server code only. It is never populated into a form, display, layout or menu
    // output. The web reads a timeline through TimelineResolver and its target-entity gate.
    { type: 'timeline', prefix: 'Timeline', folder: { bundle: 'timelines' }, restPath: '/timelines', migration: true, linkable: 'server', capture: { order: 120 }, liveRefresh: [] },
    { type: 'workflow', prefix: 'Workflow', folder: { bundle: 'workflows' }, restPath: '/workflows', migration: true, linkable: true, capture: { order: 130 }, liveRefresh: [] },
    // translation.<bundle>.<language>.yml at the bundle root, served by language.
    { type: 'translation', prefix: 'Translation', folder: { bundle: '' }, migration: true, linkable: false, capture: { order: 140 }, liveRefresh: [] },
    // The app registration: written by AppService, a capture never ships it. An app's install,
    // update or re-registration delivers its widget types anew.
    { type: 'app', prefix: 'App', folder: { root: 'system/apps' }, restPath: '/apps', migration: false, linkable: true, capture: 'never', liveRefresh: ['/fieldWidgets/types'] },
    // Where this installation runs an app. Filed beside its registration under the app's bundle and
    // written only by AppService. Its hid is derived from the app's hid. Only server code resolves
    // it, and neither a capture nor an app ever ships it.
    { type: 'appInstance', prefix: 'AppInstance', folder: { root: 'system/apps' }, migration: false, linkable: 'server', capture: 'never', liveRefresh: [] },
    // The admin's values for an app's settings, filed beside its registration under the app's bundle
    // and written by AppSettingsService alone: its hid is derived from the app's, resolvable by
    // server code only, never shipped by a capture nor by an app.
    { type: 'appSettings', prefix: 'AppSettings', folder: { root: 'system/apps' }, migration: false, linkable: 'server', capture: 'never', liveRefresh: [] },
    // Edited by hand. A seed without a hid gets a new hid on every boot.
    { type: 'list', prefix: 'List', folder: { bundle: 'lists' }, migration: false, linkable: false, capture: 'unmapped', liveRefresh: [] },
    // Written by migrations (ensureCounter / removeCounter). A capture emits it right after the
    // workflows, and apps can ship it. CounterService reads the definitions on each call. A counter
    // is addressed by its name (`{{index(name)}}`), never by its hid.
    { type: 'counter', prefix: 'Counter', folder: { bundle: 'counters' }, migration: true, linkable: false, capture: { order: 135 }, liveRefresh: [] },
    // An optional part of a bundle. Its writer files it in a folder of its own,
    // `<bundle>/features/<name>/<name>.feature.yml`. A capture emits it right after the bundle,
    // ahead of the entity and field steps and of the other document types: a writer files what
    // belongs to a feature below that folder, and finds the folder by the yml of the feature. Only
    // server code resolves it.
    { type: FEATURE_TYPE, prefix: FEATURE_HID_PREFIX, folder: { bundle: 'features' }, migration: true, linkable: 'server', capture: { order: 5 }, liveRefresh: [] },
] as const satisfies ReadonlyArray<IConfigTypeInfo>;

export type ConfigTypeName = (typeof CONFIG_TYPES)[number]['type'];

/** The types written through migration operations. */
export type MigratedConfigTypeName = Extract<(typeof CONFIG_TYPES)[number], { migration: true }>['type'];

/** The `ensure<Type>` / `remove<Type>` pair of every migrated type — the config part of `MigrationAction`. */
export type ConfigMigrationAction = `ensure${Capitalize<MigratedConfigTypeName>}` | `remove${Capitalize<MigratedConfigTypeName>}`;
