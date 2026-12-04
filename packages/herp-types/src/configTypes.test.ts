import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as root from './types.js';
import { CONFIG_TYPES } from './configTypes.js';
import type { ConfigMigrationAction } from './configTypes.js';
import type { MigrationAction } from './IMigration.js';

/**
 * @file Covers the config type table: unique types and prefixes, `type` as the lower camel case of
 * the prefix, the capture order bundleToEnsureOperations emits the document types in, the folders, paths and
 * flags it states — and, at compile time (`tsc -p tsconfig.test.json`), that the `MigrationAction`
 * derived from it is exactly the literal union IMigration.ts spelled out before, plus the counter
 * pair and the feature pair. AppInstance and AppSettings are resolvable by server code only and are
 * never captured. A feature is resolvable by server code only too, and a capture emits it first
 * of the document types.
 */

/**
 * MigrationAction as IMigration.ts spelled it out before it was derived from CONFIG_TYPES (27a99830),
 * plus ensureCounter / removeCounter, because counter is a migration type now.
 */
const LITERAL_MIGRATION_ACTIONS = [
    'ensureBundle', 'removeBundle',
    'ensureEntity', 'createEntity', 'removeEntity', 'renameEntity',
    'ensureField', 'ensureFieldInEntity', 'addField', 'removeField', 'renameField', 'changeFieldType', 'setDefault',
    'ensureMenu', 'removeMenu',
    'ensurePersona', 'removePersona',
    'ensureLayout', 'removeLayout',
    'ensureLayoutEmbedded', 'removeLayoutEmbedded',
    'ensureForm', 'removeForm',
    'ensureView', 'removeView',
    'ensureDisplay', 'removeDisplay',
    'ensureDashboard', 'removeDashboard',
    'ensureAssetType', 'removeAssetType',
    'ensureFieldWidgetType', 'removeFieldWidgetType',
    'ensureFieldWidget', 'removeFieldWidget',
    'ensureTimeline', 'removeTimeline',
    'ensureWorkflow', 'removeWorkflow',
    'ensureTranslation', 'removeTranslation',
    'ensureCounter', 'removeCounter',
    'ensureFeature', 'removeFeature',
    'removeConfigurationListEntry',
    'script',
    'databaseScript',
] as const;

type LiteralMigrationAction = (typeof LITERAL_MIGRATION_ACTIONS)[number];

/** Exact type equality: true only when each type is assignable to the other in every position. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

// Compile-time proof: deriving the config actions from the table changed nothing but the counter pair.
const derivedIsLiteral: Equals<MigrationAction, LiteralMigrationAction> = true;
// The counter row says migration: true, so its pair is a config migration action.
const counterAction: ConfigMigrationAction = 'ensureCounter';
// The same for the feature row.
const featureAction: ConfigMigrationAction = 'ensureFeature';

/** The document types in the order a capture emits them (bundleToEnsureOperations, by the rows' capture order). */
const CAPTURE_DOC_TYPE_ORDER = [
    'feature', 'fieldWidgetType', 'layout', 'layoutEmbedded', 'view', 'form', 'display', 'dashboard', 'menu', 'persona', 'fieldWidget',
    'assetType', 'timeline', 'workflow', 'counter', 'translation',
];

const lowerFirst = (value: string): string => value.charAt(0).toLowerCase() + value.slice(1);

describe('CONFIG_TYPES', () => {
    it('derives exactly the migration actions MigrationAction listed literally', () => {
        assert.equal(derivedIsLiteral, true);
        assert.equal(counterAction, 'ensureCounter');
        assert.equal(featureAction, 'ensureFeature');
        const capitalized = (type: string): string => type.charAt(0).toUpperCase() + type.slice(1);
        const derived = CONFIG_TYPES.filter((row) => row.migration).flatMap((row) => [`ensure${capitalized(row.type)}`, `remove${capitalized(row.type)}`]);
        const instructions = ['createEntity', 'renameEntity', 'ensureFieldInEntity', 'addField', 'renameField', 'changeFieldType', 'setDefault', 'removeConfigurationListEntry', 'script', 'databaseScript'];
        assert.deepEqual([...derived, ...instructions].sort(), [...LITERAL_MIGRATION_ACTIONS].sort());
    });

    it('has one row per type and per prefix, the type being the lower camel case of the prefix', () => {
        assert.equal(new Set(CONFIG_TYPES.map((row) => row.type)).size, CONFIG_TYPES.length);
        assert.equal(new Set(CONFIG_TYPES.map((row) => row.prefix)).size, CONFIG_TYPES.length);
        for (const row of CONFIG_TYPES) {
            assert.equal(row.type, lowerFirst(row.prefix), row.type);
        }
    });

    it('captures the migrated types — bundle, entity and field by steps of their own, the others in bundleToEnsureOperations\'s order', () => {
        for (const row of CONFIG_TYPES) {
            const captured = row.capture === 'special' || typeof row.capture === 'object';
            assert.equal(captured, row.migration, row.type);
            assert.equal(row.capture === 'special', ['bundle', 'entity', 'field'].includes(row.type), row.type);
        }
        const ordered = CONFIG_TYPES.flatMap((row) => (typeof row.capture === 'object' ? [{ type: row.type, order: row.capture.order }] : []))
            .sort((a, b) => a.order - b.order);
        assert.equal(new Set(ordered.map((row) => row.order)).size, ordered.length);
        assert.deepEqual(ordered.map((row) => row.type), CAPTURE_DOC_TYPE_ORDER);
    });

    it('states today\'s capture refusals and resolution', () => {
        const capture = Object.fromEntries(CONFIG_TYPES.map((row) => [row.type, row.capture]));
        // An app's instance document is skipped like its registration, and so is its settings
        // document.
        assert.deepEqual([capture.app, capture.appInstance, capture.appSettings, capture.list], ['never', 'never', 'never', 'unmapped']);
        // Counters are captured right after the workflows.
        assert.deepEqual(capture.counter, { order: 135 });
        // A feature is captured before every other document type: what belongs to it names it.
        assert.deepEqual(capture.feature, { order: 5 });
        const serverOnly = CONFIG_TYPES.filter((row) => row.linkable === 'server').map((row) => row.type);
        assert.deepEqual(serverOnly, ['timeline', 'appInstance', 'appSettings', 'feature']);
        const unlinked = CONFIG_TYPES.filter((row) => row.linkable === false).map((row) => row.type);
        assert.deepEqual(unlinked, ['translation', 'list', 'counter']);
    });

    it('files a document where its writer does, and names list paths and query families as paths', () => {
        const folder = Object.fromEntries(CONFIG_TYPES.map((row) => [row.type, row.folder]));
        assert.deepEqual(folder.bundle, { bundle: '' });
        assert.deepEqual(folder.translation, { bundle: '' });
        assert.deepEqual(folder.layoutEmbedded, { bundle: 'layouts' });
        assert.deepEqual(folder.app, { root: 'system/apps' });
        assert.deepEqual(folder.appInstance, { root: 'system/apps' });
        assert.deepEqual(folder.appSettings, { root: 'system/apps' });
        // A feature has a folder of its own below `features`, its writer adds the name.
        assert.deepEqual(folder.feature, { bundle: 'features' });
        for (const row of CONFIG_TYPES) {
            if ('restPath' in row) {
                assert.match(row.restPath, /^\/[a-zA-Z/-]+$/, row.type);
            }
            for (const family of row.liveRefresh) {
                assert.match(family, /^\/[a-zA-Z/-]+$/, row.type);
            }
        }
    });

    it('is exported from the package root', () => {
        assert.equal(root.CONFIG_TYPES, CONFIG_TYPES);
    });
});
