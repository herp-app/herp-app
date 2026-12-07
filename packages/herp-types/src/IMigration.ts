
import type { ConfigMigrationAction } from './configTypes.js';

/**
 * @file Shared contracts of migrations: the supported actions (the removal of a list entry
 * included), a migration file's shape, the parameters of its operations (the `delivery` mark of an
 * app delivery and the `feature` a document belongs to among them), an app migration with the
 * feature it belongs to, and the progress a running migration reports.
 */

/**
 * Supported migration actions.
 *
 * "ensure" actions are idempotent (safe for first-time installs, cross-app usage).
 * Other actions are mutative (the source knows the previous state).
 */
export type MigrationAction =
    // ensure<Type> / remove<Type> of every config type written through migrations (CONFIG_TYPES):
    // bundle, entity, field, menu, persona, layout, layoutEmbedded, form, view, display, dashboard,
    // assetType, fieldWidgetType (app-provided widget types), fieldWidget, timeline, workflow,
    // translation, counter, feature
    | ConfigMigrationAction
    // Entity operations
    | 'createEntity'
    | 'renameEntity'
    // Field operations
    | 'ensureFieldInEntity'
    | 'addField'
    | 'renameField'
    | 'changeFieldType'
    | 'setDefault'
    // List operations: a delivery only ever adds to a list (placements, actions, view columns,
    // enum items); this is the one way an entry leaves one. Runs once.
    | 'removeConfigurationListEntry'
    // Free-form
    | 'script'
    // Custom database script (file-based) — runs an external .ts/.js module
    // exporting `export default async function(db) {}` against the live DB.
    | 'databaseScript';


/**
 * A single operation within a migration.
 */
export interface IMigrationOperation {
    action: MigrationAction;
    params: IMigrationOperationParams;
}


/**
 * Parameters for migration operations.
 * Not all fields are required for every action - each action uses the subset it needs.
 */
export interface IMigrationOperationParams {
    /** Target entity name */
    entity?: string;
    /** Target bundle name */
    bundle?: string;
    /** Entity or field label */
    label?: string;
    /** Entity description */
    description?: string;
    /** Field name */
    name?: string;
    /** Field type (string, number, boolean, etc.) */
    fieldType?: string;
    /** Whether the field is optional */
    optional?: boolean;
    /** Default value for the field */
    default?: unknown;
    /** Source field name (for rename/changeType) */
    from?: string;
    /** Target field name (for rename) or target type (for changeType) */
    to?: string;
    /** Data transformation strategy (for changeFieldType): a cast (toString/toNumber/toBoolean/toDate) or 'drop'. */
    transform?: string;
    /** Keep/drop/move strategy for mutative field ops: renameField ('move'|'drop'), removeField ('drop'|'keep'). */
    strategy?: 'move' | 'drop' | 'keep';
    /** Ordered (filter → value) switch-cascade for setDefault backfill; the fallback value is `default`. */
    branches?: Array<{ filter: unknown; value: unknown }>;
    /** Translation language code (ensureTranslation/removeTranslation) */
    language?: string;
    /** Translation strings keyed by source string (ensureTranslation/removeTranslation) */
    strings?: Record<string, string>;
    /** Adapter-specific script (e.g. MongoDB aggregation pipeline) */
    pipeline?: unknown[];
    /** Target collection name (for script operations) */
    collection?: string;
    /** Path (relative to the migration .yml file) of an external script module
     *  for the `databaseScript` action. The module's default export must be
     *  `async function(db: Db, stores, helpers): Promise<void>` — `stores` holds the native
     *  handles of the other stores, `helpers.counters` the counter api (next, peek, set, compact),
     *  so a script never imports core code by path. */
    scriptPath?: string;
    /**
     * Set on the operations the core derives from an app's delivery, never in a migration file.
     * `owner`: the lists of the document (placements, actions, view columns, enum items) merge
     * additively and keys that belong to the instance after the create (a serial's format) are kept.
     * `dock`: the document is another party's — only list entries are added, nothing is created.
     * Without it an ensure writes what it is sent, as a designer save needs it.
     */
    delivery?: 'owner' | 'dock';
    /**
     * The feature the document belongs to, for an ensure of a type that carries the key `feature`.
     * A Feature hid sets the key. Null or "" deletes it: the document belongs to the core of its
     * bundle. Without the param the key is left alone. A missing param deletes the key (core) only
     * under `delivery: 'owner'`. A dock never uses the param. A migration that an app ships never
     * carries it.
     */
    feature?: string | null;
    /** removeConfigurationListEntry: the config type of the document holding the list (`form`, `view`, `field`, …). */
    configType?: string;
    /** removeConfigurationListEntry: the key of the list (`layouts`, `actions`, `viewType`, `items`, …). */
    list?: string;
    /** removeConfigurationListEntry: what the entry is told apart by — the hid it places, or an item key. */
    entry?: string;
    /** Set by MigrationExecutor at runtime — absolute path of the migration .yml
     *  the operation comes from. Used to resolve `scriptPath` relative imports. */
    _sourcePath?: string;
    /** Additional adapter-specific options */
    [key: string]: unknown;
}


/**
 * One operation of a running migration, reported as it is applied.
 *
 * A migration stops at its first failing operation, so knowing which one that was — and how many
 * never ran — is the difference between a diagnosis and a guess. Reported through a callback handed
 * to the executor with the migration rather than a shared emitter, so an event can always be
 * attributed to the run that caused it.
 */
export interface IMigrationOperationEvent {
    /** Position within the migration, 1-based. */
    index: number;
    /** Number of operations the migration carries. */
    total: number;
    action: MigrationAction;
    /** What the operation touches, e.g. "parcel · carrier" — for a readable log line. */
    target: string;
    status: "done" | "failed";
    error?: string;
}


/**
 * A complete migration file definition.
 */
export interface IMigration {
    /** Unique migration ID: Migration.{bundle}.{sequence} */
    _mid: string;
    /** Who created this migration (herp-core | app-name | user) */
    source: string;
    /** Sequential order within the bundle */
    sequence: number;
    /** Bundle this migration belongs to */
    bundle: string;
    /** Human-readable description */
    label: string;
    /** Dependencies: { [bundle]: minSequence } */
    requires?: Record<string, number>;
    /** Ordered list of operations to execute */
    operations: IMigrationOperation[];
    /**
     * Never run at boot: only an operator runs it, through `POST /api/system/migrations/<mid>/run`,
     * as often as needed (e.g. renumbering kanban weights, or a step that must follow an external
     * sync). Boots neither run nor retry it.
     */
    onDemand?: boolean;
    /** Set by MigrationLoader at runtime — absolute filesystem path of the
     *  source .yml. Used to resolve script paths in databaseScript operations. */
    _sourcePath?: string;
}


/**
 * Tracking entry stored in _herp_migrations collection.
 */
export interface IMigrationStatus {
    _mid: string;
    source: string;
    sequence: number;
    bundle: string;
    status: 'applied' | 'failed';
    appliedAt: Date;
    error?: string;
}


/**
 * Version manifest (version.yml / _herp_meta in DB).
 */
export interface IVersionManifest {
    herp: string;
    bundles?: Record<string, string>;
    apps?: Record<string, string>;
}


/**
 * A migration an app ships in its install manifest.
 *
 * The app ships only the ensure operations, a label, and the target bundle NAME; the core
 * assigns `source` (the app name), `sequence`, and `_mid` when it applies the migration via
 * `MigrationService.createAndApplyMigration` — this split keeps sequence numbers collision-free
 * with locally-authored (designer) migrations in the same bundle.
 */
export interface IAppMigration {
    /** Target bundle NAME (the directory under configurations/), e.g. "shipping" — not the bundle hid. */
    bundle: string;
    /**
     * The app version this migration belongs to (semver).
     *
     * An app ships its whole update path, and the core applies what lies between the installed
     * and the target version. That makes the version the migration's identity: everything up to the
     * installed version is done by definition, so nothing has to be tracked and a migration cannot
     * run twice — which matters because the mutative operations a migration exists for are not
     * idempotent. A fresh installation applies none of them: the shipped configuration already is
     * the target state.
     */
    version: string;
    /** Human-readable label; becomes the migration label and filename slug. */
    label: string;
    /** Ordered ensure* operations. Idempotent and merge-into-existing (config layer only). */
    operations: IMigrationOperation[];
    /**
     * The hid of the feature this migration belongs to. Left out, it belongs to the core of the
     * bundle. A feature's migrations run only where the feature is installed.
     */
    feature?: string;
}
