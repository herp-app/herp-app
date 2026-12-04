import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Bundle as a registered configuration type: found by its name alone (a bundle has no bundle
 * above it, so its document carries no `bundle` key) and filed as `<name>/<name>.bundle.yml`. The
 * generic writer does not fit it: it would add a looked-up `bundle` key to the identity and to a
 * created document. So all three operations are hooks into bundleMigrationOperations next to this file,
 * which stays their implementation, and the key rules below only state what they persist (`color`
 * reaches the yml although BundleSchema has no such field), the description's also that a cleared one
 * goes, which BundleResolver hands on past its build (`ConfigTypeRegistry.clearedValues`).
 * The rule of `requires` (what the core of the bundle needs) says that an empty list leaves the yml,
 * and that a designer save never sends it. A bundle carries no `feature` key (`featureKey: false`):
 * it is the core itself, and what it holds without naming a feature belongs to it. Linkable, capture
 * and folder come from its herp-types
 * CONFIG_TYPES row: linkable true; `"special"` — a capture emits it by a step of its own, ahead of
 * everything it holds. The bundle branch of the config events
 * and the guard against deleting a system bundle stay where they are. Pure: the schema class,
 * BundleService and the writers are reached lazily.
 */

const operations = () => import("./bundleMigrationOperations.js");

export const bundleConfigType = defineConfigType({
    info: configTypeInfo("bundle"),
    noun: "bundle", nounCapitalized: "Bundle",
    schema: async () => (await import("./BundleSchema.js")).default,
    runtime: async () => {
        const { default: BundleService } = await import("./BundleService.js");
        return {
            reload: () => BundleService.getInstance().reload(),
            getById: (hid: string) => BundleService.getInstance().getBundleById(hid),
        };
    },
    lifecycle: { slot: "bundle" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["_hid", "type"],
        // The bundle is the core: it belongs to no feature.
        featureKey: false,
        // ensureBundle deletes the description for a cleared one (null or "") on an update.
        keys: [
            { key: "description", keepEmpty: "nullOrEmptyString" }, { key: "icon" }, { key: "color" },
            // Maintained in the yml by hand: a designer save never sends it, so it stays.
            { key: "requires", keepEmpty: "notNonEmptyArray", onCreate: "notNonEmptyArray", param: false },
        ],
        remove: "unlink", changeKind: "keys",
        hooks: {
            ensure: async (ctx, params) => (await operations()).ensureBundle(ctx, params),
            remove: async (ctx, params) => (await operations()).removeBundle(ctx, params),
            changeKind: async (ctx, params) => (await operations()).bundleChangeKind(ctx, params),
        },
    },
});
