import { configTypeInfo, defineConfigType } from "../../configTypes/defineConfigType.js";

/**
 * @file LayoutEmbedded as a registered configuration type: the keys its `ensureLayoutEmbedded`
 * writer persists and its owning service. Linkable, capture position and folder come from its
 * herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads an embedded layout hid from
 * LayoutService and caches it, so outputs carry populated embedded layouts as before; filed in the
 * bundle's `layouts/` folder, beside the layouts. A document of a feature is filed in the same
 * folder below the folder of that feature (`<bundle>/features/<feature name>/layouts`). No
 * lifecycle slot of its own: LayoutService loads and reloads the embedded layouts with the layouts
 * (LIFECYCLE_OWNERS: layout), so its runtime only looks them up. No designer writes one, so no
 * params builder sends these keys. Pure: the schema class and LayoutService are reached lazily.
 */

export const layoutEmbeddedConfigType = defineConfigType({
    info: configTypeInfo("layoutEmbedded"),
    noun: "layoutEmbedded", nounCapitalized: "LayoutEmbedded",
    schema: async () => (await import("./LayoutEmbeddedSchema.js")).default,
    runtime: async () => {
        const { default: LayoutService } = await import("../LayoutService.js");
        return {
            getById: (hid: string) => LayoutService.getInstance().getLayoutEmbeddedById(hid),
        };
    },
    lifecycle: { owner: "layout" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            // A create writes every value that is not undefined, null and "" included; an update writes each value sent as it is.
            { key: "description", onCreate: "defined" },
            { key: "embeddedType", onCreate: "defined" },
        ],
        remove: "unlink", changeKind: "keys",
    },
});
