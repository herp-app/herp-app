import { configTypeInfo, defineConfigType } from "../configTypes/defineConfigType.js";

/**
 * @file Translation as a registered configuration type: one document per bundle and language, found
 * by its language (it has no name and no label) and filed at the bundle root as
 * `translation.<bundle>.<language>.yml`. The generic writer does not fit it: an update merges the
 * shipped strings into the file and the app wins for the keys it ships, a remove drops the shipped
 * keys and soft-deletes the file once none is left, and the change detection compares the shipped
 * keys only. So all three operations are hooks into translationMigrationOperations next to this file,
 * which stays their implementation, and the key rule below only states what they persist. A
 * translation carries no `feature` key: the one document of a bundle and a language holds the
 * strings of the core and of every feature. In a delivered package the key marks the unit a
 * translation belongs to (`featureKey: "marker"`): the selection merges the translations of the
 * selected units, and no writer writes or compares the key. Linkable, capture position and folder
 * come from its herp-types CONFIG_TYPES row. Not resolvable (linkable false): TranslationService
 * merges the documents of a language across bundles, and a translation is served by its language,
 * never by its hid. The `untranslated` runtime catalog is no configuration type and stays outside.
 * Pure: the schema class, TranslationService and the writers are reached lazily.
 */

const operations = () => import("./translationMigrationOperations.js");

export const translationConfigType = defineConfigType({
    info: configTypeInfo("translation"),
    noun: "translation", nounCapitalized: "Translation",
    schema: async () => (await import("./TranslationSchema.js")).default,
    runtime: async () => {
        const { default: TranslationService } = await import("./TranslationService.js");
        return {
            reload: () => TranslationService.getInstance().reload(),
            // Never asked: the type is not linkable, a translation is addressed by its language.
            getById: () => undefined,
        };
    },
    lifecycle: { slot: "translation" },
    persistence: {
        kind: "migration", identity: ["language"], writeIdentifiers: ["language", "type"],
        // One document per bundle and language for the core and all features. In a package the
        // key only marks the unit that delivers a translation.
        featureKey: "marker",
        fileName: (params) => `translation.${params.bundle}.${params.language}`,
        keys: [{ key: "strings" }],
        remove: "soft", changeKind: "keys",
        hooks: {
            ensure: async (ctx, params) => (await operations()).ensureTranslation(ctx, params),
            remove: async (ctx, params) => (await operations()).removeTranslation(ctx, params),
            changeKind: async (ctx, params) => (await operations()).translationChangeKind(ctx, params),
        },
    },
});
