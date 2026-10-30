import type { IMigrationOperation, IMigrationOperationParams, MigrationAction } from 'herp-types';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';

/**
 * @file Capture a bundle's configuration as `ensure*` migration operations: the inverse of the
 * ensure writers, turning config ymls back into the operations that would write them. Types a
 * capture never ships (the app registration, and every registered type whose descriptor says so)
 * are skipped; any other unmapped type fails loud.
 *
 * Consumers:
 * - cli/captureBundle.ts (`pnpm --filter api capture-bundle`): dev→live promotion and
 *   export-as-app, writing one app-shippable ensure migration for a bundle.
 * - apps/configuration/appConfigurationGroups.ts: the configurations an app ships, as operations
 *   per bundle. Installing, updating and re-applying an app run them (applyAppConfigurations); the
 *   install/update review lists what they would change (appConfigurationChanges).
 */

/** A raw parsed config object. Kept structural so both herp-types' and the api's `IValues` fit. */
type ConfigObject = Record<string, unknown>;

/**
 * Leaf document config types, at an emit position where a type's referents already exist by the
 * time it is applied (layout before views/forms; views before menus that link to them). The legacy
 * rows: a type registered in ConfigTypeRegistry takes its descriptor's capture order instead, the
 * number its CONFIG_TYPES row states.
 */
const DOC_TYPE_ORDER: Record<string, number> = {
    fieldWidgetType: 10, layout: 20, layoutEmbedded: 30, view: 40, form: 50, display: 60, dashboard: 70, menu: 80,
    persona: 90, fieldWidget: 100, assetType: 110, timeline: 120, workflow: 130, translation: 140,
};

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

/** A document type a capture emits: the `ensure<Type>` of its documents, and its position. */
interface IDocTypeCapture {
    type: string;
    action: MigrationAction;
    order: number;
}

/**
 * The document types a capture emits, by position: a type registered in ConfigTypeRegistry as its
 * descriptor says, every other one by its DOC_TYPE_ORDER / DOC_ACTION row. A registered type's row
 * is never read, also when its descriptor emits nothing. On an equal position the legacy row comes
 * first.
 */
function docTypeCaptures(registry: ConfigTypeRegistry): Array<IDocTypeCapture> {
    const legacy = Object.entries(DOC_TYPE_ORDER)
        .filter(([type]) => !registry.get(type))
        .map(([type, order]) => ({ type, action: DOC_ACTION[type], order }));
    return [...legacy, ...registry.captureEntries()].sort((a, b) => a.order - b.order);
}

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
    const registry = ConfigTypeRegistry.getInstance();
    const docTypes = docTypeCaptures(registry);

    // A config type with a schema but no emit mapping would be dropped silently (as layoutEmbedded
    // once was): validation passes, install "succeeds", nothing is written and the change never even
    // shows in the review. Fail loud instead. `app` is the instance-level registration a bundle
    // capture deliberately never ships, so it is allowed here rather than emitted.
    const EMITTED_TYPES = new Set<string>(['bundle', 'entity', 'field', ...docTypes.map((capture) => capture.type)]);
    const NOT_CAPTURED_TYPES = new Set<string>(['app']);
    // A registered type whose descriptor says a capture never ships it is skipped as well.
    const skipped = new Set<string>([...NOT_CAPTURED_TYPES, ...registry.notCapturedTypes()]);
    for (const config of configObjects) {
        const type = String(config.type);
        if (!EMITTED_TYPES.has(type) && !skipped.has(type)) {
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
    for (const { type, action } of docTypes) {
        for (const config of byType(type)) {
            ops.push({ action, params: toParams(config, bundleName, bundleHid, ['bundle']) });
        }
    }

    return ops;
}
