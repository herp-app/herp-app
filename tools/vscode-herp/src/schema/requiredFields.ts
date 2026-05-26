/**
 * Required-field metadata per config type.
 *
 * Top-level requirements come from the auto-extracted `schemas.generated.json`
 * (via `requiredFieldsFromSchema()` in `registry.ts`). The fallbacks and the
 * fieldType-specific extras below cover schemas the extractor doesn't fully
 * resolve — primarily Bundle (which inherits some keys from a base class) and
 * `type=field` whose required keys depend on `fieldType:`.
 */
import { requiredFieldsFromSchema } from "./registry";

const COMMON_REQUIRED = ["_hid", "type", "bundle", "name", "label"];

const REQUIRED_BY_TYPE: Record<string, string[]> = {
    bundle: ["_hid", "type", "name", "label"],
    entity: [...COMMON_REQUIRED, "fields"],
    field: [...COMMON_REQUIRED, "fieldType"],
    fieldWidget: [...COMMON_REQUIRED, "widgetType", "configuration"],
    form: [...COMMON_REQUIRED, "entity"],
    view: [...COMMON_REQUIRED, "viewType", "entity"],
    display: [...COMMON_REQUIRED, "entity"],
    menu: [...COMMON_REQUIRED, "icon", "action"],
    layout: [...COMMON_REQUIRED, "root"],
    persona: [...COMMON_REQUIRED, "icon", "color", "primaryMenu"],
    microservice: ["_hid", "type", "name", "label"],
};

/**
 * Extra requirements depending on `fieldType:` for type=field.
 */
const REQUIRED_BY_FIELD_TYPE: Record<string, string[]> = {
    enumeration: ["items"],
    multiple: ["items"],
    block: ["fields"],
    document: ["fields"],
    reference: [], // `reference: { type: ... }` is checked by the schema, optional in YAML when widget supplies default
    referenceMultiple: [],
};

export function requiredFieldsFor(type: string, fieldType?: string): string[] {
    const fromSchema = requiredFieldsFromSchema(type);
    const base = fromSchema.length > 0 ? unionUnique(fromSchema, REQUIRED_BY_TYPE[type] ?? []) : (REQUIRED_BY_TYPE[type] ?? []);
    if (type === "field" && fieldType) {
        const extra = REQUIRED_BY_FIELD_TYPE[fieldType] ?? [];
        return unionUnique(base, extra);
    }
    return base;
}

function unionUnique(a: string[], b: string[]): string[] {
    const out = [...a];
    for (const item of b) if (!out.includes(item)) out.push(item);
    return out;
}
