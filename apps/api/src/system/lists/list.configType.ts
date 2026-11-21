import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file List as a registered configuration type, without a writer (`none`): an admin edits a
 * bundle's `lists` folder by hand and ListService merges those documents by name into its code
 * seeds, which carry no hid, so a rebuild gives every seeded list a new one. Linkable, capture and
 * folder come from its herp-types CONFIG_TYPES row: not resolvable (linkable false), a list is
 * addressed by its name; `"unmapped"` — no capture operation exists, so the capture of a bundle
 * holding a list throws rather than drop it. Never reloaded (its lifecycle slot): a hand-edited list
 * needs a restart. ListService keeps its own ListSchema, because lists load before the field
 * registry. Pure: the schema class is reached lazily.
 */

export const listConfigType = defineConfigType({
    info: configTypeInfo("list"),
    noun: "list", nounCapitalized: "List",
    schema: async () => (await import("./ListSchema.js")).default,
    runtime: async () => ({
        // Never asked: the type is not linkable, a list is addressed by its name.
        getById: () => undefined,
    }),
    lifecycle: { slot: "list" },
    persistence: { kind: "none" },
});
