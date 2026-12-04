import type { IFieldString } from "../../fields/fields/FieldString.js";

/**
 * @file The "Label override" setting of every widget type that shows the label of a referenced
 * record. Without it the record shows its own label (`_label`): the default reference label of its
 * entity, else its title, label or name.
 */

/**
 * The `labelTemplate` setting of a reference widget type, with its own stable `hid`. The text may hold
 * context pills, e.g. {{context(referencedContent:/name;defaultValue:-)}}. The pills are stored as
 * written, the web resolves them against the referenced record.
 */
export function referenceLabelOverride(hid: string): IFieldString {
    return {
        _hid: hid,
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "string",
        name: "labelTemplate",
        label: "Label override",
        description: "The label of the referenced record with pills. The label of the record when empty.",
        optional: true,
        expressions: { mode: "store", allowed: ["context"] },
    };
}
