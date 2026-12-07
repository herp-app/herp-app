import FieldMultiple from "../fields/fields/FieldMultiple.js";
import { FEATURE_KEY } from "herp-types";

/**
 * @file The `requires` field of the bundle schema and the feature schema: a list of entries, each
 * with the hid of a bundle, optionally the hid of one feature of it, and a label for messages. The
 * hids are plain texts and no references. What a unit needs may be missing on this instance, and a
 * reference would be resolved. Saying that a unit is missing is the job of the installation. An
 * update replaces the list as a whole. The check of a list is in requirements.ts.
 */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

export function requiresField(description: string): FieldMultiple {
    return new FieldMultiple({
        type: "field", bundle: SYSTEM_BUNDLE, fieldType: "multiple", name: "requires", label: "Requires", optional: true, description,
        // The sent list wins as it is. The default would pair each entry with the stored one at the
        // same index and keep its `feature` and `label`, which makes a requirement nobody wrote.
        options: { updateItems: "replace" },
        items: {
            type: "field", bundle: SYSTEM_BUNDLE, fieldType: "document", name: "items", label: "Requirement",
            fields: {
                bundle: { type: "field", bundle: SYSTEM_BUNDLE, fieldType: "string", name: "bundle", label: "Bundle", description: "The hid of the bundle" },
                feature: {
                    type: "field", bundle: SYSTEM_BUNDLE, fieldType: "string", name: FEATURE_KEY, label: "Feature", optional: true,
                    description: "The hid of a feature of that bundle. Without it the core of the bundle is meant",
                },
                label: {
                    type: "field", bundle: SYSTEM_BUNDLE, fieldType: "string", name: "label", label: "Label", optional: true,
                    description: "The name a message shows when the unit is missing",
                },
            },
        },
    });
}
