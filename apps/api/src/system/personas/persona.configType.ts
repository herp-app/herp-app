import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Persona as a registered configuration type: the keys its `ensurePersona` writer persists,
 * its lifecycle slot and its owning service. Linkable, capture position and folder come from its
 * herp-types CONFIG_TYPES row: linkable true — `Resolver.resolve` reads a persona hid from
 * PersonaService and caches it, so outputs carry populated personas as before. PersonaService
 * builds the params of a designer save from these keys (`ConfigTypeRegistry.toParams`), so they are
 * the one list of what a persona save sends. Pure: the schema class and PersonaService are reached
 * lazily.
 */

export const personaConfigType = defineConfigType({
    info: configTypeInfo("persona"),
    noun: "persona", nounCapitalized: "Persona",
    schema: async () => (await import("./PersonaSchema.js")).default,
    runtime: async () => {
        const { default: PersonaService } = await import("./PersonaService.js");
        return {
            reload: () => PersonaService.getInstance().reload(),
            getById: (hid: string) => PersonaService.getInstance().getPersonaById(hid),
        };
    },
    lifecycle: { slot: "persona" },
    persistence: {
        kind: "migration", identity: ["name"], writeIdentifiers: ["name", "type"],
        keys: [
            // An update deletes the description for a cleared one (null or ""), so a description cleared in the designer leaves the yml.
            { key: "description", keepEmpty: "nullOrEmptyString" }, { key: "icon" }, { key: "color" }, { key: "primaryMenu", reference: true },
            // A create writes it right after the label, a missing or null value as 0.
            { key: "weight", createDefault: () => 0 },
            // An update writes it when a migration sends it; a create never does, a designer save never sends it.
            { key: "deleted", onCreate: "omit", param: false },
        ],
        remove: "soft", changeKind: "keys",
    },
});
