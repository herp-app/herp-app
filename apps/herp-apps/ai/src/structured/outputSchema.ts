import { enumerationItemLabel, parseWorkflowUserForm, workflowUserFormSchema } from "herp-types";
import type { EnumerationItemsHolder, IField, ISchema } from "herp-types";

/**
 * @file The node's output schema: the `schema` config value (the inline designer's blob or a plain
 * field map, read like Ask user's form) turned into the JSON Schema the model answers against.
 * Field descriptions (else labels) become descriptions, `document` and `multiple` nest, optional
 * fields stay out of `required`.
 */

export type JsonSchema = { [key: string]: unknown };

/** The fields the answer must have, or nothing when the node asks for plain text. */
export function readOutputSchema(value: unknown): ISchema | undefined {
    const parsed = parseWorkflowUserForm(value);
    if (!parsed) throw new Error("The output schema is unreadable — expected field definitions");
    if (parsed.kind === "empty") return undefined;
    const schema = workflowUserFormSchema(parsed);
    return Object.keys(schema).length > 0 ? schema : undefined;
}

/** The JSON Schema of an object with `schema`'s fields. */
export function toJsonSchema(schema: ISchema): JsonSchema {
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    for (const [key, field] of Object.entries(schema)) {
        const name = field.name || key;
        properties[name] = fieldSchema(field);
        if (!field.optional) required.push(name);
    }
    return { type: "object", properties, required, additionalProperties: false };
}

function describe(field: IField, extra?: string): { description?: string } {
    const description = [field.description || field.label, extra].filter((part) => !!part).join(". ");
    return description ? { description } : {};
}

function fieldSchema(field: IField): JsonSchema {
    const options = (field.options ?? {}) as { min?: unknown; max?: unknown };
    const min = typeof options.min === "number" ? options.min : undefined;
    const max = typeof options.max === "number" ? options.max : undefined;
    switch (field.fieldType) {
        case "string":
        case "phone":
            return { type: "string", ...describe(field) };
        case "number":
        case "percentage":
            return {
                type: "number", ...describe(field),
                ...(min !== undefined && { minimum: min }), ...(max !== undefined && { maximum: max }),
            };
        case "boolean":
            return { type: "boolean", ...describe(field) };
        case "enumeration": {
            // Items are documents ({ label, … }) or, in older schemas, the label alone.
            const holder = field as IField & EnumerationItemsHolder;
            const keys = Object.keys(holder.items ?? {});
            const labels = keys.map((key) => {
                const label = enumerationItemLabel(holder, key);
                return label && label !== key ? `${key} (${label})` : key;
            });
            return { type: "string", enum: keys, ...describe(field, keys.length ? `One of: ${labels.join(", ")}` : undefined) };
        }
        case "date":
            return { type: "string", ...describe(field, "An ISO 8601 date and time") };
        case "dateOnly":
            return { type: "string", ...describe(field, "An ISO 8601 date (YYYY-MM-DD)") };
        case "reference":
            return { type: "string", ...describe(field, "The hid of a herp record") };
        case "document": {
            const fields = (field as IField & { fields?: ISchema }).fields ?? {};
            return { ...toJsonSchema(fields), ...describe(field) };
        }
        case "multiple": {
            const items = (field as IField & { items?: IField }).items;
            return {
                type: "array", ...describe(field),
                ...(items && typeof items === "object" && { items: fieldSchema(items) }),
                ...(min !== undefined && { minItems: min }), ...(max !== undefined && { maxItems: max }),
            };
        }
        case "keyValue":
            return { type: "object", additionalProperties: { type: "string" }, ...describe(field) };
        default:
            // Field types without a JSON shape of their own (unknown, …): any value.
            return { ...describe(field) };
    }
}
