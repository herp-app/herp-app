import { BULK_EXCLUDED_FIELD_NAMES, BULK_EXCLUDED_FIELD_TYPES, isBulkEditableFieldType } from "herp-types";
import { isBulkClosedComposite } from "herp-core";
import type { ISchema } from "../schemas/ISchema.js";
import type { IField } from "../fields/Field.js";
import Schema from "../schemas/Schema.js";
import { eachFieldDeep } from "../schemas/SchemaUtils.js";
import { getBulkOperationsForField } from "./BulkOperationUtils.js";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Path delimiter on the wire — `/` like the filter form schema (a dot
 *  collides with the frontend's path implementation; the web maps it back). */
export const BULK_PATH_DELIMITER = "/";

/**
 * @file The bulk form schema of a content type: which field paths a bulk edit offers and which
 * operations each of them takes. The web builds the bulk form from it, and the server takes only
 * what it offers (BulkOperationService.assertOffered). Nothing below a closed composite like a
 * dateRange is offered (`bulkClosed` in the herp-types composite table).
 */

/**
 * The schema a bulk-edit form is built from — one block per editable field
 * path whose sub-fields are the offered operations (see
 * {@link getBulkOperationsForField}). The sibling of FilterFormSchema.
 *
 * Not offered: system fields, generated/virtual/secret types, protected,
 * forbidden and read-only (`options.disabled`) fields, composite parents
 * (their components are offered instead), and anything BELOW a multiple, a
 * block or a keyValue — an edit "inside every item" / "inside whichever
 * variant" / "inside every entry" has no meaningful single target. A dateRange
 * offers neither itself nor its parts (`bulkClosed` in the herp-types composite table).
 */
class BulkOperationFormSchema extends Schema {

    constructor(schema: Schema) {
        super("BulkOperationForm" + schema.name);

        const blocks: ISchema = {};
        // Paths whose subtree is never offered (multiples, blocks, keyValues, closed composites).
        const closedPrefixes: string[] = [];
        let labelChain: Array<string> = [];

        eachFieldDeep(schema, (path, fieldName, field) => {
            if (path.length < labelChain.length) {
                labelChain = labelChain.slice(0, path.length);
                labelChain[path.length - 1] = field.label;
            }
            if (path.length > labelChain.length) {
                labelChain.push(field.label);
            }
            if (path.length === labelChain.length) {
                labelChain[labelChain.length - 1] = field.label;
            }

            const joined = path.join(BULK_PATH_DELIMITER);
            if (closedPrefixes.some(prefix => joined.startsWith(prefix + BULK_PATH_DELIMITER))) {
                return;
            }
            // A path below a keyValue would need the key of an entry, which a field path does not
            // have, so it could never be applied.
            if (field.fieldType === "multiple" || field.fieldType === "block" || field.fieldType === "keyValue"
                || isBulkClosedComposite(field.fieldType)) {
                closedPrefixes.push(joined);
            }

            if (path.length === 1 && BULK_EXCLUDED_FIELD_NAMES.includes(fieldName)) { return; }
            if (BULK_EXCLUDED_FIELD_TYPES.includes(field.fieldType)) { return; }
            if (field.protected || field.forbidden) { return; }
            if ((field as IField & { options?: { disabled?: boolean } }).options?.disabled) { return; }
            // Composite parents (measure, …): only the components are offered.
            if (!isBulkEditableFieldType(field.fieldType)) { return; }

            const label = labelChain.map(text => `{{t(${text})}}`).join(" - ");
            const operations = getBulkOperationsForField({ ...field, label });
            if (Object.keys(operations).length === 0) { return; }

            blocks[joined] = {
                type: "field",
                fieldType: "block",
                name: joined,
                label,
                bundle: BUNDLE,
                optional: true,
                fields: operations,
            } as IField;
        });

        this.load({
            operations: {
                name: "operations",
                label: "Operations",
                type: "field",
                fieldType: "multiple",
                bundle: BUNDLE,
                optional: true,
                items: {
                    type: "field",
                    fieldType: "block",
                    name: "operation",
                    label: "Operation",
                    bundle: BUNDLE,
                    fields: blocks,
                },
            } as IField,
        });
    }

    getDefinition(): ISchema {
        const definition = super.getDefinition();

        // remove hid fields added by schema automatically
        const blocks = definition.operations.items["fields"] as ISchema;
        for (const fieldName of Object.keys(blocks)) {
            delete (blocks[fieldName]["fields"] as ISchema)["_hid"];
        }

        return definition;
    }
}

export default BulkOperationFormSchema;
