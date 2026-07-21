import type { IField } from "../../../fields/Field.js";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Compact inline field definition for node type schemas (designer forms
 *  and pill discovery) — same shape the config schemas use. */
export function field(name: string, fieldType: string, label: string, extra: Partial<IField> = {}): IField {
    return {
        // Stable name-derived hid: the designer feeds these schemas straight
        // into <Form>, whose widgets dereference `_hid` unconditionally and
        // use it as the React key. Do NOT use `new HerpId("Field")` here —
        // a fresh random hid per fetch would remount every widget on each
        // descriptor reload. Names are unique within each schema, so the
        // derived hid is unique per form and stable across requests.
        _hid: `workflowNodeField.${name}`,
        type: "field",
        bundle: BUNDLE,
        fieldType,
        name,
        label,
        ...extra,
    } as IField;
}

/**
 * Bundle NAME binding of node configs: the designer renders the standard
 * reference widget (options from `/bundles`), but the generic `valueKey`
 * option makes it PERSIST the bundle's `name` instead of the hid — workflow
 * ymls reference bundle/entity by name for readability, and the engine,
 * write-time validation and designer consumers all match on names.
 */
export function bundleBindingField(extra: Partial<IField> = {}): IField {
    return field("bundle", "reference", "Bundle", {
        reference: { type: "Bundle" },
        options: { valueKey: "name" },
        ...extra,
    });
}

/** Entity NAME binding of node configs — see {@link bundleBindingField}. */
export function entityBindingField(extra: Partial<IField> = {}): IField {
    return field("entity", "reference", "Entity", {
        reference: { type: "Entity" },
        options: { valueKey: "name" },
        ...extra,
    });
}
