import { referenceTargetsFor } from "./registry";

/**
 * @file Reference rules used by the completion and diagnostics providers.
 *
 * The first source of truth is `schemas.generated.json`, exposed via
 * `referenceTargetsFor()` in `registry.ts`. `pnpm --filter api dump-schemas`
 * (apps/api/src/scripts/dumpSchemas.ts) writes that file. When the API cannot
 * be booted, `scripts/extractSchemas.ts` writes a thinner one
 * (`pnpm extract-schemas:ast`).
 *
 * The hand-curated table below acts as a fallback for keys that
 * appear in YAML lists/positions that aren't declared in the runtime *Schema.ts
 * files — e.g. layout `slots[].element`, form `layouts[]`, or top-level
 * universal keys like `bundle:` and `feature:`.
 *
 * Most keys are matched by name alone, at any depth. `bundle` and `feature` name
 * the unit of a document, so they are references only at its top level and in a
 * `requires` entry (`at`). Elsewhere they are plain keys, e.g. a field named
 * feature in the `fields` of an entity. Callers that know the key path of the
 * position pass it, see `yamlPath.ts`.
 */

export interface RefRule {
    /** Matches when the current key name (final yaml path segment) equals this string. */
    key: string;
    /** _hid type prefix that values at this position must have. */
    target: string;
    /** Optional restriction on the enclosing config type (raw lowercase yaml `type:` value). */
    inConfigType?: string;
    /**
     * The only positions where the key is a reference, as the keys that enclose it (`[]` = the top
     * level of a document, `["requires", "items"]` = an entry of `requires`). Absent: any depth.
     * At any other position the key is no reference, also not by the extracted schema.
     */
    at?: ReadonlyArray<ReadonlyArray<string>>;
}

/** Where a key that names the unit of a document is a reference: the top level and a `requires` entry. */
const UNIT_KEY_POSITIONS: ReadonlyArray<ReadonlyArray<string>> = [[], ["requires", "items"]];

export const REFERENCE_RULES: RefRule[] = [
    // Universal — every config that has a bundle: line points to a Bundle (also in a `requires` entry).
    { key: "bundle", target: "Bundle", at: UNIT_KEY_POSITIONS },
    // Universal — a feature: line names the Feature a config belongs to (also in a `requires` entry).
    { key: "feature", target: "Feature", at: UNIT_KEY_POSITIONS },

    // Entity references
    { key: "entity", target: "Entity", inConfigType: "form" },
    { key: "entity", target: "Entity", inConfigType: "view" },
    { key: "entity", target: "Entity", inConfigType: "display" },

    // FieldWidget composition
    { key: "widgetType", target: "FieldWidgetType", inConfigType: "fieldWidget" },
    { key: "forField", target: "Field", inConfigType: "fieldWidget" },

    // Forms / displays — layout slots and layout reference
    { key: "layout", target: "Layout" },
    { key: "element", target: "Field" },

    // Menu structure
    { key: "parent", target: "Menu", inConfigType: "menu" },
    { key: "link", target: "Form" }, // Menu actions reference Form/View/Display — Form first; users get Form & View suggestions if loose-mode kicks in
    { key: "edit", target: "Form" },
    { key: "display", target: "Display" },

    // Persona
    { key: "primaryMenu", target: "Menu", inConfigType: "persona" },

    // Field widgets
    { key: "defaultInputWidget", target: "FieldWidget" },
    { key: "defaultDisplayWidget", target: "FieldWidget" },

    // View actions / row actions
    { key: "field", target: "Field" },
];

/**
 * Whether `key` may be a reference at `path` (the keys that enclose it): false only for a key whose
 * rule lists its positions (`at`) when `path` is none of them.
 */
export function referenceKeyHoldsAt(key: string, path: ReadonlyArray<string>): boolean {
    const positions = REFERENCE_RULES.find((rule) => rule.key === key && rule.at)?.at;
    return !positions || positions.some((position) => position.length === path.length && position.every((step, i) => step === path[i]));
}

/**
 * Looks up the target type for a given yaml key in a given config type.
 * Returns undefined if no rule matches, or when `path` (the keys that
 * enclose the key, if the caller knows them) is no position of the key.
 *
 * Resolution order:
 *   1. extracted schema (top-level + FieldBlock-nested keys)
 *   2. config-type-scoped hand-curated rule
 *   3. generic hand-curated rule
 */
export function resolveTargetType(key: string, configType: string | undefined, path?: ReadonlyArray<string>): string | undefined {
    if (path && !referenceKeyHoldsAt(key, path)) return undefined;
    if (configType) {
        const fromSchema = referenceTargetsFor(configType, key);
        if (fromSchema && fromSchema.length > 0) return fromSchema[0];
    }
    const scoped = REFERENCE_RULES.find((r) => r.key === key && r.inConfigType === configType);
    if (scoped) return scoped.target;
    const generic = REFERENCE_RULES.find((r) => r.key === key && !r.inConfigType);
    return generic?.target;
}

/**
 * Returns every accepted target type for `<key>` in `<configType>`. Useful for
 * the diagnostics provider, which needs to accept any of multiple targets
 * (e.g. menu.action.link can be Entity, Form, or View). Empty when `path`
 * is no position of the key, like `resolveTargetType`.
 */
export function resolveAllTargetTypes(key: string, configType: string | undefined, path?: ReadonlyArray<string>): string[] {
    if (path && !referenceKeyHoldsAt(key, path)) return [];
    const out: string[] = [];
    if (configType) {
        const fromSchema = referenceTargetsFor(configType, key);
        if (fromSchema) out.push(...fromSchema);
    }
    const scoped = REFERENCE_RULES.find((r) => r.key === key && r.inConfigType === configType);
    if (scoped && !out.includes(scoped.target)) out.push(scoped.target);
    const generic = REFERENCE_RULES.find((r) => r.key === key && !r.inConfigType);
    if (generic && !out.includes(generic.target)) out.push(generic.target);
    return out;
}
