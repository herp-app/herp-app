import type { ISchema } from "../schemas/ISchema.js";

const PermissionSchemaDefinition: ISchema = {
    label: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "string",
        name: "label",
        label: "Label",
        description: "Human readable name of the permission",
    },
    type: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "enumeration",
        name: "type",
        label: "Type",
        items: {
            allow: "Allow",
            disallow: "Disallow",
        }
    },
    schema: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "string",
        name: "schema",
        label: "Schema",
        description: "The schema name to apply this permission on. You can use regex.",
    },
    filter: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "filter",
        name: "filter",
        label: "Filter",
        description: "Filter the content must pass to apply this permission.",
        optional: true,
    },
    fields: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "multiple",
        name: "fields",
        label: "Fields",
        items: {
            type: "field",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "items",
            label: "Element",
        },
        description: "A chain that selects a place in a hierarchical tree",
        optional: true,
    },
    actions: {
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "multiple",
        name: "actions",
        label: "Actions",
        items: {
            type: "string",
            label: "Element",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "items",
        },
        description: "An action associated with this permission. Action all is reserved by the system."
    },
};

export default PermissionSchemaDefinition;