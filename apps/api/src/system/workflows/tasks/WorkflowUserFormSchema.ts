import type { ISchema } from "../../schemas/ISchema.js";
import { parseWorkflowUserForm, workflowUserFormSchema } from "herp-types";
import Schema from "../../schemas/Schema.js";
import { getFieldInstance } from "../../fields/fields/index.js";

/**
 * The inline designer mints READABLE field hids (`Field.workflow_<suffix>`)
 * that are not ObjectId-based — `Field`'s BaseCollection would throw parsing
 * them. Validation instances need neither identity nor presentation: strip
 * `_hid` recursively (the field's Joi schema defaults a fresh valid one) and
 * the widget references (display-only, may be embedded objects after
 * hydration).
 */
function sanitizeForValidation(definition: unknown): unknown {
    if (!definition || typeof definition !== "object" || Array.isArray(definition)) return definition;
    const { _hid, defaultInputWidget, defaultDisplayWidget, ...rest } =
        definition as Record<string, unknown>;
    const out: Record<string, unknown> = { ...rest };
    if (out.fields && typeof out.fields === "object" && !Array.isArray(out.fields)) {
        const fields: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(out.fields as Record<string, unknown>)) {
            fields[key] = sanitizeForValidation(value);
        }
        out.fields = fields;
    }
    if (out.items) out.items = sanitizeForValidation(out.items);
    return out;
}

/**
 * THE owner of the ask-user form value: a stored `formSchema` is either a
 * legacy plain field-definition map or the inline designer's
 * `IWorkflowUserForm` blob — `fromConfig` parses EITHER shape (via the
 * shared tolerant readers in herp-types) into a real Schema, so submissions
 * validate exactly like content without the form ever being a registered
 * entity. Generic layers (FieldSchema, the task entity's storage field)
 * know nothing about the blob; every consumer (node fail-fast at suspend
 * time, task submission) goes through this class.
 */
export default class WorkflowUserFormSchema extends Schema {

    private constructor(formFields: ISchema) {
        // No hid: submissions are plain value objects, not content records.
        super("WorkflowUserForm", { generateHid: false });
        for (const [name, definition] of Object.entries(formFields)) {
            this.setField(name, getFieldInstance(sanitizeForValidation(definition) as typeof definition));
        }
    }

    /**
     * Build the validation schema from a stored `formSchema` value. Throws
     * on unreadable shapes, broken blobs (missing field references) and
     * empty forms — callers fail fast instead of accepting a form nobody
     * can render or submit.
     */
    public static fromConfig(formSchema: unknown): WorkflowUserFormSchema {
        const parsed = parseWorkflowUserForm(formSchema);
        if (!parsed || parsed.kind === "empty") {
            throw new Error("The workflow user form is unreadable or empty — expected a field map or an IWorkflowUserForm blob");
        }
        // Throws on missing field references inside a blob.
        const formFields = workflowUserFormSchema(parsed) as unknown as ISchema;
        if (Object.keys(formFields).length === 0) {
            throw new Error("The workflow user form declares no fields");
        }
        return new WorkflowUserFormSchema(formFields);
    }
}
