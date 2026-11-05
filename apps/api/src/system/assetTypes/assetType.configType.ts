import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file AssetType as a registered configuration type: the keys its `ensureAssetType` writer persists,
 * its lifecycle slot and its owning service. Linkable, capture position and folder come from its
 * herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads an asset type hid from
 * AssetTypeService and caches it, so outputs carry populated asset types as before. AssetTypeService
 * keeps its hand-written designer params builder: it sends the description before `allowed`, and
 * `toParams` would reorder the params of a written migration file. The system Image and Document
 * types, which a yml of the same hid overrides, stay AssetTypeService's. Pure: the schema class and
 * AssetTypeService are reached lazily.
 */

export const assetTypeConfigType = defineConfigType({
    info: configTypeInfo("assetType"),
    noun: "asset type", nounCapitalized: "Asset type",
    schema: async () => (await import("./AssetTypeSchema.js")).default,
    runtime: async () => {
        const { default: AssetTypeService } = await import("./AssetTypeService.js");
        return {
            reload: () => AssetTypeService.getInstance().reload(),
            getById: (hid: string) => AssetTypeService.getInstance().getAssetTypeById(hid),
        };
    },
    lifecycle: { slot: "assetType" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        // An update sets `allowed` and `deleted` first, then the optional keys, each deleted when cleared.
        keys: [
            { key: "allowed", onCreate: "defined" },
            // The only type a create writes it for: a delivered soft-deleted asset type is created deleted.
            { key: "deleted", onCreate: "defined", param: false },
            { key: "description", keepEmpty: "falsyOrNoKeys", onCreate: "defined" },
            { key: "fields", keepEmpty: "falsyOrNoKeys", onCreate: "defined" },
            { key: "viewer", keepEmpty: "falsyOrNoKeys", onCreate: "defined" },
            { key: "previewService", keepEmpty: "falsyOrNoKeys", onCreate: "defined" },
            { key: "constraints", keepEmpty: "falsyOrNoKeys", onCreate: "defined" },
            { key: "versioning", keepEmpty: "falsyOrNoKeys", onCreate: "defined" },
        ],
        // A create writes every defined key, empty ones too, in this order.
        createOrder: ["description", "allowed", "fields", "viewer", "previewService", "constraints", "versioning", "deleted"],
        remove: "soft", changeKind: "keys",
    },
});
