import type { ISchema, ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IFilter } from "./Filter.js";
import Schema from "../schemas/Schema.js";
import { eachFieldDeep } from "../schemas/SchemaUtils.js";
import Filter from "./Filter.js";
import type FilterSchema from "./FilterSchema.js";
import { getFiltersForField } from "./FilterUtils.js";

/**
 * @file The schema of a filter form. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 */


class FilterFormSchema extends Schema {

    constructor(schema: Schema) {
        super("FilterForm" + schema.name);

        let filterSchemaToLoad: ISchema = {};

        let labelChain: Array<string> = [];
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

            if (field.fieldType === "document" || field.fieldType === "block") {
                return;
            }

            // Composite parents (measure, …): the filter form offers their
            // COMPONENTS (amount/unit — visited by eachFieldDeep via `fields`),
            // never the object itself.
            if (field.fieldType === "measure") {
                return;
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
        });
        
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