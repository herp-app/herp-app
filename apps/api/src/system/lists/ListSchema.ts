import type { IValues } from "../fields/BaseCollection.js";
import type { IList } from "herp-types";
import type { ISchema, ISchemaValidationOptions } from "../schemas/ISchema.js";
import Schema from "../schemas/Schema.js";
import List from "./List.js";

/**
 * @file The schema of a list configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * Schema for `list` configurations (`type: list`). Deliberately self-contained
 * (inline field definitions, no FieldService lookups): lists load BEFORE the
 * field registry, because fields with `options.itemsSource` resolve their
 * items from lists at construction time.
 *
 * `itemFields` and `items` are validated by {@link List} itself — the item
 * shape is base fields + the list's own `itemFields`, which a static schema
 * cannot express.
 */
export default class ListSchema extends Schema {

    constructor() {
        super("List");

        this.load({
            type: { type: "field", fieldType: "string", bundle: BUNDLE, name: "type", label: "Type" },
            bundle: { type: "field", fieldType: "string", bundle: BUNDLE, name: "bundle", label: "Bundle" },
            name: { type: "field", fieldType: "string", bundle: BUNDLE, name: "name", label: "Name" },
            label: { type: "field", fieldType: "string", bundle: BUNDLE, name: "label", label: "Label" },
            itemFields: { type: "field", fieldType: "unknown", bundle: BUNDLE, name: "itemFields", label: "Item Fields", optional: true },
            items: { type: "field", fieldType: "unknown", bundle: BUNDLE, name: "items", label: "Items" },
        } as unknown as ISchema);
    }

    build(data: IValues, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): List {
        const built = super.build(data, dataBeforeUpdate, options);
        return new List(built.values as unknown as IList, this);
    }
}
