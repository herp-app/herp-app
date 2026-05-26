import type { ISchema } from "../schemas/ISchema.js";
import type { IFilter } from "./Filter.js";
import Schema from "../schemas/Schema.js";
import { eachFieldDeep } from "../schemas/SchemaUtils.js";
import Filter from "./Filter.js";
import { getFiltersForField } from "./FilterUtils.js";


class FilterSchema extends Schema {

    constructor(contentSchema: Schema) {
        super("Filter" + contentSchema.name);

        // go through every field of given schema to generate a filter schema
        let filterSchemaToLoad: ISchema = {};
        eachFieldDeep(contentSchema, (path, fieldName, field, schemaPath) => {
            // filtering keyValue fields is not supported right now -> needs implementation
            if (field.fieldType === "keyValue") {
                return;
            }

            // After the Hid-string refactor, primitive hid strings flow
            // through eachFieldDeep where IField objects are expected; skip
            // those non-Field entries instead of trying to build filters
            // for them (the old branch matched ReferenceValue instances
            // for the same purpose).
            if (typeof field === "string" || !field || typeof (field as IField).fieldType !== "string") {
                return;
            }

            let fieldFilters = getFiltersForField(field);

            filterSchemaToLoad[path.join(".")] = {
                type: "field",
                fieldType: "document",
                name: field.name,
                label: field.label,
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                optional: true,
                fields: fieldFilters,
            };
        });
        
        this.load({
            fields: {
                type: "field",
                fieldType: "document",
                name: "fields",
                label: "Fields",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fields: {
                    ...filterSchemaToLoad,
                    "$text": {
                        type: "field",
                        fieldType: "document",
                        name: "$text",
                        label: "Fulltext",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        optional: true,
                        fields: {
                            $search: {
                                type: "field",
                                fieldType: "string",
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: "search",
                                label: "Search",
                                optional: true,
                            },
                            $language: {
                                type: "field",
                                fieldType: "string",
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: "language",
                                label: "Language",
                                description: "ISO 639-1 (Two letter codes)",
                                optional: true,
                            },
                            $caseSensitive: {
                                type: "field",
                                fieldType: "boolean",
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: "caseSensetive",
                                label: "Case Sensetive",
                                optional: true,
                            },
                            $diacriticSensitive: {
                                type: "field",
                                fieldType: "boolean",
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: "diacriticSensetive",
                                label: "Diacritic Sensetive",
                                optional: true,
                            },
                        }
                    },
                },
            }
        });
    }


    build(data: IFilter, dataBeforeUpdate?: IFilter): Filter {
        let filterValues = super.build(data, dataBeforeUpdate);

        // Alter fulltext search
        if (filterValues.hasOwnProperty("$text")) {
            filterValues["$text"]["$caseSensitive"] = false;
            filterValues["$text"]["$diacriticSensitive"] = true;
        }
        return new Filter(filterValues.values as IFilter, this);
    }
}

export default FilterSchema;