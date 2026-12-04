import type { ISchema, ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IFilter } from "./Filter.js";
import type { IField } from "../fields/Field.js";
import { compositeFilterFormParts, isCompositeFieldType, isCompositeFilterFormPart } from "herp-types";
import Schema from "../schemas/Schema.js";
import { eachFieldDeep } from "../schemas/SchemaUtils.js";
import Filter from "./Filter.js";
import type FilterSchema from "./FilterSchema.js";
import { getFiltersForField } from "./FilterUtils.js";

/**
 * @file The schema of a filter form. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back). A composite field (measure, dateRange) is
 * never offered itself, only the parts the herp-types composite table names, also inside lists at
 * any depth. Nothing below a keyValue is offered. `withoutFiltersOn` takes the filters on one field
 * out of a definition, for a resolver that serves it.
 */

/** The field a list holds at its deepest level (the items of a list of lists). Any other field is returned as it is. */
function innermostItems(field: IField): IField {
    let current = field;
    while (current.fieldType === "multiple") {
        const items = (current as IField & { items?: unknown }).items;
        if (typeof items !== "object" || items === null) {
            return current;
        }
        current = items as IField;
    }
    return current;
}

/** The composite type of a field, or of the items of a list (also of a list of lists). A list of composites shows the parts of its items. */
function compositeTypeOf(field: IField): string | undefined {
    const fieldType = innermostItems(field).fieldType;
    return isCompositeFieldType(fieldType) ? fieldType : undefined;
}

/**
 * Takes the filters on one field out of the definition of a filter form: the filter on the field
 * itself and on every path below it. The form offers one entry per path, a nested path with `/`.
 * A resolver calls it for a field whose filter no client can fill, before it serves the
 * definition. The definition is changed in place and returned.
 *
 * @param definition what `FilterFormSchema.getDefinition()` gave
 * @param fieldName  the name of the field in the schema the filter form was made from
 */
export function withoutFiltersOn(definition: ISchema, fieldName: string): ISchema {
    const offered = (definition as Record<string, { items?: { fields?: ISchema } }>).filters?.items?.fields ?? {};
    for (const path of Object.keys(offered)) {
        if (path.split("/")[0] === fieldName) {
            delete offered[path];
        }
    }
    return definition;
}


class FilterFormSchema extends Schema {

    constructor(schema: Schema) {
        super("FilterForm" + schema.name);

        let filterSchemaToLoad: ISchema = {};

        let labelChain: Array<string> = [];
        // The composite type per path of a composite (or a list of them), to sort out its parts
        const compositePaths = new Map<string, string>();
        // Places kept for composite parts. A part the field does not have is removed at the end.
        const reservedPaths = new Set<string>();
        // Paths whose subtree is never offered: below a keyValue a path would address an entry key, not a field
        const closedPrefixes: string[] = [];
        eachFieldDeep(schema, (path, fieldName, field, schemaPath) => {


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

            const joined = path.join("/");
            if (closedPrefixes.some(prefix => joined.startsWith(prefix + "/"))) {
                return;
            }
            if (innermostItems(field).fieldType === "keyValue") {
                closedPrefixes.push(joined);
            }

            if (field.fieldType === "document" || field.fieldType === "block") {
                return;
            }

            // A part of a composite is offered only when the composite table names it
            const parentType = compositePaths.get(path.slice(0, -1).join("/"));
            if (parentType !== undefined && !isCompositeFilterFormPart(parentType, fieldName)) {
                return;
            }

            // Composite parents (measure, dateRange) and lists of them: the filter form offers
            // their parts (visited by eachFieldDeep via `fields`), never the object itself.
            const compositeType = compositeTypeOf(field);
            if (compositeType !== undefined) {
                compositePaths.set(joined, compositeType);
                const namedParts = compositeFilterFormParts(compositeType);
                // Keep the place of each named part, so the form shows them in the order of the table
                for (const part of namedParts ?? []) {
                    reservedPaths.add([...path, part].join("/"));
                    filterSchemaToLoad[[...path, part].join("/")] = undefined as unknown as IField;
                }
                // A list of composites keeps its own condition (an $in of whole values), as before.
                // Not when the table names the parts, then the form offers only those.
                if (field.fieldType !== "multiple" || namedParts !== undefined) {
                    return;
                }
            }

            // keyValue filtering is not supported (FilterSchema skips these
            // fields the same way) — offering them in the form would only
            // produce conditions the validation rejects. Also avoids
            // rebuilding keyValue defs whose inline `items` are no
            // registered fields (e.g. the asset `meta` store).
            if (field.fieldType === "keyValue") {
                return;
            }

            let fieldFilters = getFiltersForField(
                {
                    ...field,
                    label: labelChain.map(text => `{{t(${text})}}`).join(" - "),
                },
                "form"
            );

            // use / as delimiter for nested document paths in filters. Using a dot causes complex problems with the path implementation in the frontend. The frontend then replaces the / to a dot.
            filterSchemaToLoad[path.join("/")] = {
                type: "field",
                fieldType: "block",
                name: path.join("/"),
                label: labelChain.map(text => `{{t(${text})}}`).join(" - "),
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                optional: true,
                fields: fieldFilters,
                defaultInputWidget: "FieldWidget.624bed69bc690b5417e69724",
            };
            reservedPaths.delete(path.join("/"));
        });
        for (const path of reservedPaths) {
            delete filterSchemaToLoad[path];
        }
        
        this.load({
            filters: {
                name: "filters",
                label: "Filters",
                type: "field",
                fieldType: "multiple",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                defaultInputWidget: "FieldWidget.62611ca7b3c622e42344ce8b",
                optional: true,
                items: {
                    type: "field",
                    fieldType: "block",
                    name: "filter",
                    label: "Filter",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    defaultInputWidget: "FieldWidget.624bed69bc690b5417e69724",
                    fields: filterSchemaToLoad,
                }
            },
        });
    }

    getDefinition(): ISchema {
        let definition = super.getDefinition();

        // remove hid fields added by schema automatically
        for (const fieldName of Object.keys(definition.filters.items["fields"])) {
            delete definition.filters.items["fields"][fieldName]["fields"]["_hid"];
        }

        return definition;
    }


    build(data: IFilter, dataBeforeUpdate?: IFilter, options?: ISchemaValidationOptions): Filter {
        const filterValues = super.build(data, dataBeforeUpdate, options);
        return new Filter(filterValues.values as IFilter, this as unknown as FilterSchema);
    }
}

export default FilterFormSchema;