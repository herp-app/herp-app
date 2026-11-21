import type { IMigrationOperation, IMigrationOperationParams } from 'herp-types';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import type { DeliveryMode } from '../configTypes/configurationListMerge.js';

/**
 * @file Capture a bundle's configuration as `ensure*` migration operations: the inverse of the
 * ensure writers, turning config ymls back into the operations that would write them. Each type's
 * descriptor in ConfigTypeRegistry says how a capture treats it, as its CONFIG_TYPES row states:
 * emitted at its position, emitted by a step of its own (bundle, entity, field), or skipped on
 * purpose (the app registration and the documents filed beside it); any other type fails loud.
 *
 * Consumers:
 * - cli/exportBundleMigration.ts (`pnpm --filter api export-bundle-migration`). It writes one
 *   ensure migration for a bundle that an app can ship. Use it to move config from dev to live,
 *   or to export a bundle as an app.
 * - apps/configuration/appConfigurationGroups.ts: the configurations an app ships, as operations
 *   per bundle. Installing, updating and re-applying an app run them (applyAppConfigurations); the
 *   install/update review lists what they would change (appConfigurationChanges). They ask for a
 *   delivery: as the `owner` of the bundle, whose field and document operations are marked so their
 *   lists merge additively, or as a `dock` into the bundle of another party, which emits no bundle
 *   and no entity and only adds entries (fields into entities, list entries into documents).
 */

/** A raw parsed config object. Kept structural so both herp-types' and the api's `IValues` fit. */
type ConfigObject = Record<string, unknown>;

/**
 * The types the capture's own steps emit (1-4 below). A type counts as emitted by them while its
 * descriptor says capture 'special'; a descriptor saying so of any other type still fails loud.
 */
const SPECIAL_STEP_TYPES: ReadonlyArray<string> = ['bundle', 'entity', 'field'];

/**
 * Keys no captured operation carries: `type` is a literal the writer sets, and `_sourcePath` is the
 * migration file the executor hands every operation — older field writers copied it into the field
 * yml, and where an operation once came from is no part of the configuration.
 */
const NEVER_CAPTURED_KEYS = new Set<string>(['type', '_sourcePath']);

/** How a capture is applied; without a delivery every operation replaces what it is sent, as before. */
export interface ICaptureOptions {
    /**
     * `owner`: the bundle is the deliverer's own. Its entity, field and document operations carry
     * `delivery: 'owner'`, so the writers merge their lists and keep the keys of the instance.
     * `dock`: the bundle belongs to another party. No bundle and no entity is written; fields are
     * docked into the entities and the other operations carry `delivery: 'dock'`, so only list
     * entries are added and nothing is created.
     */
    delivery?: DeliveryMode;
}

/**
 * Turn a raw config object into ensure-op params: drop the never-captured keys and the excluded
 * ones, remap the stored bundle HID to the bundle NAME the writers expect, and pass the hid as
 * `bundleHid` so the generic writers skip the lookup. A delivery is named in the params when the
 * operation is one the writers apply by it.
 */
function storedConfigToParams(config: ConfigObject, bundleName: string, bundleHid: string, omitKeys: Array<string>, delivery?: DeliveryMode): IMigrationOperationParams {
    const params: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(config)) {
        if (NEVER_CAPTURED_KEYS.has(key) || omitKeys.includes(key)) {
            continue;
        }
        params[key] = value;
    }
    params.bundle = bundleName;
    params.bundleHid = bundleHid;
    if (delivery) {
        params.delivery = delivery;
    }
    return params as IMigrationOperationParams;
}

/**
 * Capture a bundle's config as one merged list of `ensure*` operations — the inverse of the config
 * ensure-writers. Applying the result reproduces the bundle's config, MERGING into whatever the
 * target instance already has: the captured keys are written over, everything the capture says
 * nothing about is left alone — above all the entity `fields` map, which no operation ever replaces
 * wholesale. This is the generator behind dev→live promotion and export-as-app; migrations are
 * never hand-authored.
 *
 * The mapping is generic (drop `type`, remap bundle hid→name, forward `_hid`) except for the
 * entity/field pair, which is decomposed so no `fields` map is ever written wholesale:
 *   - each entity → `ensureEntity` (without its `fields` map);
 *   - each field → standalone `ensureField` (creates the field file);
 *   - each `entity.fields[key] = fieldHid` → `ensureFieldInEntity` (additive dock by hid; a field
 *     referenced by N entities yields N docks).
 *
 * @param configObjects raw parsed config yml objects belonging to the bundle (all types), including
 *                      the bundle's own config
 * @param bundleName    the bundle NAME (op params + folder layout use the name)
 * @param bundleHid     the bundle hid (kept as the on-disk `bundle` key)
 * @param options       how the capture is applied (a delivery as owner or as dock)
 */
export function bundleToEnsureOperations(configObjects: Array<ConfigObject>, bundleName: string, bundleHid: string, options: ICaptureOptions = {}): Array<IMigrationOperation> {
    const { delivery } = options;
    const dock = delivery === 'dock';
    const ops: Array<IMigrationOperation> = [];
    const byType = (type: string): Array<ConfigObject> => configObjects.filter((config) => config.type === type);
    const registry = ConfigTypeRegistry.getInstance();
    // The document types at the positions their descriptors state, where a type's referents already
    // exist by the time it is applied (layout before views and forms, views before the menus that
    // link to them).
    const docTypes = registry.captureEntries();

    // A config type with a schema but no emit mapping would be dropped silently (as layoutEmbedded
    // once was): validation passes, install "succeeds", nothing is written and the change never even
    // shows in the review. Fail loud instead. A type whose descriptor says a capture never ships it,
    // such as the instance-level app registration, is allowed here rather than emitted.
    const special = SPECIAL_STEP_TYPES.filter((type) => registry.get(type)?.capture === 'special');
    const EMITTED_TYPES = new Set<string>([...special, ...docTypes.map((capture) => capture.type)]);
    const skipped = registry.notCapturedTypes();
    for (const config of configObjects) {
        const type = String(config.type);
        if (!EMITTED_TYPES.has(type) && !skipped.has(type)) {
            throw new Error(
                `bundleToEnsureOperations: config type "${type}" (${String(config._hid)}) has no emit mapping — it `
                + `would be silently dropped. Give its CONFIG_TYPES row a capture position, or capture 'never' `
                + `if a bundle capture should never ship it, and register its descriptor in BUILT_IN_CONFIG_TYPES.`,
            );
        }
    }

    // 1. bundle — never for a dock: the bundle is another party's
    const bundleConfig = configObjects.find((config) => config.type === 'bundle' && String(config._hid) === bundleHid)
        ?? configObjects.find((config) => config.type === 'bundle');
    if (bundleConfig && !dock) {
        ops.push({ action: 'ensureBundle', params: storedConfigToParams(bundleConfig, bundleName, bundleHid, ['bundle']) });
    }

    // 2. entities (without their fields map — the docks below rebuild it additively). A dock never
    // writes the entity itself: its label and settings are the owner's, and a missing one is not created.
    // An owner's entity is marked, so its search fields merge.
    const entities = byType('entity');
    for (const entity of entities) {
        if (!dock) {
            ops.push({ action: 'ensureEntity', params: storedConfigToParams(entity, bundleName, bundleHid, ['fields', 'bundle'], delivery) });
            continue;
        }
        // A dock adds to the lists of the entity only (its search fields); without any, there is
        // nothing for an entity operation to do and the field docks below are all it brings.
        const lists = Object.keys(ConfigTypeRegistry.getInstance().configurationListsOf('entity')).filter((key) => entity[key] !== undefined);
        if (lists.length) {
            const kept = ['_hid', 'name', ...lists];
            const omitted = Object.keys(entity).filter((key) => !kept.includes(key));
            ops.push({ action: 'ensureEntity', params: storedConfigToParams(entity, bundleName, bundleHid, omitted, delivery) });
        }
    }

    // 3. fields — standalone, creating the field files (a dock only adds list entries to them)
    for (const field of byType('field')) {
        ops.push({ action: 'ensureField', params: storedConfigToParams(field, bundleName, bundleHid, ['bundle'], delivery) });
    }

    // 4. dock each field into its entity/entities by hid (additive, preserves foreign fields)
    for (const entity of entities) {
        const entityName = String(entity.name);
        const fields = entity.fields;
        if (fields && typeof fields === 'object') {
            for (const [key, fieldHid] of Object.entries(fields as Record<string, unknown>)) {
                ops.push({
                    action: 'ensureFieldInEntity',
                    params: { entity: entityName, key, field: String(fieldHid), bundle: bundleName, bundleHid },
                });
            }
        }
    }

    // 5. document types, in dependency-friendly order (their descriptors' positions)
    for (const { type, action } of docTypes) {
        for (const config of byType(type)) {
            ops.push({ action, params: storedConfigToParams(config, bundleName, bundleHid, ['bundle'], delivery) });
        }
    }

    return ops;
}
