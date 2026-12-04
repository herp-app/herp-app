import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";
import { FEATURE_TYPE } from "herp-types";

/**
 * @file Feature as a registered configuration type: an optional part of a bundle. `ensureFeature` /
 * `removeFeature` write it through the generic operations. A new feature is filed in a folder of its
 * own, `<bundle>/features/<name>/<name>.feature.yml`, where the documents that belong to it are
 * filed too. A feature is installed when its document is loaded from the tree: it lies there, it
 * builds and it is not marked deleted. A second document of the same bundle and name with another
 * hid is not loaded (FeatureService). The remove unlinks the file, so that the writer never makes
 * a soft-deleted feature. A feature name is unique only within its bundle, so an update writes the
 * document back by bundle, name and type.
 * A cleared value (no description, not enabled by default, an empty `requires`) equals a missing key,
 * for the writer and for the change detection. A feature carries no `feature` key itself
 * (`featureKey: false`): it belongs to its bundle and to no other feature, so a `feature` param of an
 * `ensureFeature` is not written. Linkable, capture position and folder come from its
 * herp-types CONFIG_TYPES row: resolvable by server code only, and a capture emits it before the
 * other document types. The capture also puts it ahead of its entity and field steps, right after
 * the bundle (bundleToEnsureOperations): the yml of a feature has to lie in the tree before a
 * document of it is created. Never cached by the Resolver: the owner is a cheap in-memory lookup, and
 * whether a feature is installed must never be answered from before a removal. Pure: the schema
 * class and FeatureService are reached lazily.
 */

export const featureConfigType = defineConfigType({
    info: configTypeInfo(FEATURE_TYPE),
    noun: "feature", nounCapitalized: "Feature",
    cache: false,
    schema: async () => (await import("./FeatureSchema.js")).default,
    runtime: async () => {
        const { default: FeatureService } = await import("./FeatureService.js");
        return {
            reload: () => FeatureService.getInstance().reload(),
            getById: (hid: string) => FeatureService.getInstance().getFeatureById(hid),
        };
    },
    lifecycle: { slot: FEATURE_TYPE },
    persistence: {
        // Written back by its bundle too, so a namesake of another bundle in the same file is left alone.
        kind: "migration", identity: ["name"], writeIdentifiers: ["bundle", "name", "type"],
        // A feature is part of its bundle, never of another feature.
        featureKey: false,
        // The folder of the feature below `features`, then the document.
        fileName: (params) => `${String(params.name)}/${String(params.name)}.feature`,
        keys: [
            { key: "description", keepEmpty: "nullOrEmptyString" },
            // false is the default, so only true is kept.
            { key: "enabledByDefault", keepEmpty: "falsy" },
            { key: "requires", keepEmpty: "notNonEmptyArray", onCreate: "notNonEmptyArray" },
        ],
        remove: "unlink", changeKind: "clearAware",
    },
});
