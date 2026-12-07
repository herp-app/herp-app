import type { ISchema, ISchemaValidationOptions } from "../../schemas/ISchema.js";
import type BaseCollection from "../../fields/BaseCollection.js";
import type { IValues } from "../../fields/BaseCollection.js";
import { parseWorkflowUserForm, workflowUserFormSchema } from "herp-types";
import Schema from "../../schemas/Schema.js";
import { getFieldInstance } from "../../fields/fields/index.js";

/**
 * @file Validation schema of a workflow task's stored form (field map or IWorkflowUserForm
 * blob): parses either shape and sanitizes the field definitions (no hids, widgets or
 * expression resolution) so user submissions validate like content, a `null` emptying a field
 * as it does in a record. User input runs the preparation pass like a write (buildInput).
 */

/**
 * The inline designer mints READABLE field hids (`Field.workflow_<suffix>`)
 * that are not ObjectId-based — `Field`'s BaseCollection would throw parsing
 * them. Validation instances need neither identity nor presentation: strip
 * `_hid` recursively (the field's Joi schema defaults a fresh valid one) and
 * the widget references (display-only, may be embedded objects after
 * hydration). `expressions` goes too: the values validated here are user
 * input (task submissions), and a field with `expressions.mode: "resolve"`
 * would otherwise resolve `{{…}}` strings the user typed.
 */
function sanitizeForValidation(definition: unknown): unknown {
    if (!definition || typeof definition !== "object" || Array.isArray(definition)) { return definition; }
    const { _hid, defaultInputWidget, defaultDisplayWidget, expressions, ...rest } =
        definition as Record<string, unknown>;
    const out: Record<string, unknown> = { ...rest };
    if (out.fields && typeof out.fields === "object" && !Array.isArray(out.fields)) {
        const fields: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(out.fields as Record<string, unknown>)) {
            fields[key] = sanitizeForValidation(value);
        }
        out.fields = fields;
    }
    if (out.items) { out.items = sanitizeForValidation(out.items); }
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

    /**
     * Validates user input (a task submission, a scan payload) strictly, with the preparation
     * pass of a write first. So a time value gets the zone of the given tenant, else of the
     * default tenant, and a moment in a dateOnly field is cut in that zone. The input is no
     * record, so only the tenant is handed on as the record values. No counters are drawn.
     */
    public async buildInput(values: IValues, tenant?: string): Promise<IValues> {
        const prepared = await this.prepare(values, undefined, { rootValues: tenant ? { tenant } : {} });
        return this.build(values, undefined, { strict: true, prepared }).values;
    }

    /** Submissions follow the record contract: a `null` empties a field (nullEmpties). */
    build(data: IValues, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): BaseCollection {
        return super.build(data, dataBeforeUpdate, { nullEmpties: true, ...options });
    }
}
