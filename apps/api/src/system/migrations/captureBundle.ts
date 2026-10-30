import type { IMigrationOperation, IMigrationOperationParams, MigrationAction } from 'herp-types';

/**
 * @file Capture a bundle's configuration as `ensure*` migration operations — the generator behind
 * dev→live promotion and export-as-app. Types a capture never ships (the app registration and the
 * documents filed beside it) are named explicitly; any other unmapped type fails loud.
 */

/** A raw parsed config object. Kept structural so both herp-types' and the api's `IValues` fit. */
type ConfigObject = Record<string, unknown>;

/**
 * Leaf document config types, in an emit order where a type's referents already exist by the time
 * it is applied (layout before views/forms; views before menus that link to them).
 */
const DOC_TYPE_ORDER: Array<string> = [
    'fieldWidgetType', 'layout', 'layoutEmbedded', 'view', 'form', 'display', 'dashboard', 'menu', 'persona', 'fieldWidget',
    'assetType', 'timeline', 'workflow', 'translation',
];

const DOC_ACTION: Record<string, MigrationAction> = {
    fieldWidgetType: 'ensureFieldWidgetType',
    layout: 'ensureLayout',
    layoutEmbedded: 'ensureLayoutEmbedded',
    view: 'ensureView',
    form: 'ensureForm',
    display: 'ensureDisplay',
    dashboard: 'ensureDashboard',
    menu: 'ensureMenu',
    persona: 'ensurePersona',
    fieldWidget: 'ensureFieldWidget',
    assetType: 'ensureAssetType',
    timeline: 'ensureTimeline',
    workflow: 'ensureWorkflow',
    translation: 'ensureTranslation',
};

/**
 * Keys no captured operation carries: `type` is a literal the writer sets, and `_sourcePath` is the
 * migration file the executor hands every operation — older field writers copied it into the field
 * yml, and where an operation once came from is no part of the configuration.
 */
const NEVER_CAPTURED_KEYS = new Set<string>(['type', '_sourcePath']);

/**
 * Turn a raw config object into ensure-op params: drop the never-captured keys and the excluded
 * ones, remap the stored bundle HID to the bundle NAME the writers expect, and pass the hid as
 * `bundleHid` so the generic writers skip the lookup.
 */
function toParams(config: ConfigObject, bundleName: string, bundleHid: string, omitKeys: Array<string>): IMigrationOperationParams {
    const params: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(config)) {
        if (NEVER_CAPTURED_KEYS.has(key) || omitKeys.includes(key)) {
            continue;
        }
        params[key] = value;
    }
    params.bundle = bundleName;
    params.bundleHid = bundleHid;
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
 */
export function captureBundle(configObjects: Array<ConfigObject>, bundleName: string, bundleHid: string): Array<IMigrationOperation> {
    const ops: Array<IMigrationOperation> = [];
    const byType = (type: string): Array<ConfigObject> => configObjects.filter((config) => config.type === type);

    // A config type with a schema but no emit mapping would be dropped silently (as layoutEmbedded
    // once was): validation passes, install "succeeds", nothing is written and the change never even
    // shows in the review. Fail loud instead. `app` is the instance-level registration a bundle
    // capture deliberately never ships, so it is allowed here rather than emitted.
    const EMITTED_TYPES = new Set<string>(['bundle', 'entity', 'field', ...DOC_TYPE_ORDER]);
    const NOT_CAPTURED_TYPES = new Set<string>(['app']);
    for (const config of configObjects) {
        const type = String(config.type);
        if (!EMITTED_TYPES.has(type) && !NOT_CAPTURED_TYPES.has(type)) {
            throw new Error(
                `captureBundle: config type "${type}" (${String(config._hid)}) has no emit mapping — it `
                + `would be silently dropped. Add it to DOC_TYPE_ORDER/DOC_ACTION, or to NOT_CAPTURED_TYPES `
                + `if a bundle capture should never ship it.`,
            );
        }
    }

    // 1. bundle
    const bundleConfig = configObjects.find((config) => config.type === 'bundle' && String(config._hid) === bundleHid)
        ?? configObjects.find((config) => config.type === 'bundle');
    if (bundleConfig) {
        ops.push({ action: 'ensureBundle', params: toParams(bundleConfig, bundleName, bundleHid, ['bundle']) });
    }

    // 2. entities (without their fields map — the docks below rebuild it additively)
    const entities = byType('entity');
    for (const entity of entities) {
        ops.push({ action: 'ensureEntity', params: toParams(entity, bundleName, bundleHid, ['fields', 'bundle']) });
    }

    // 3. fields — standalone, creating the field files
    for (const field of byType('field')) {
        ops.push({ action: 'ensureField', params: toParams(field, bundleName, bundleHid, ['bundle']) });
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

    // 5. document types, in dependency-friendly order
    for (const type of DOC_TYPE_ORDER) {
        for (const config of byType(type)) {
            ops.push({ action: DOC_ACTION[type], params: toParams(config, bundleName, bundleHid, ['bundle']) });
        }
    }

    return ops;
}
