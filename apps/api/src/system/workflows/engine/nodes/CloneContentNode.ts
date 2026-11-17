import type { IValues } from "../../../fields/BaseCollection.js";
import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import ContentService from "../../../content/ContentService.js";
import { cloneContentValues, cloneableFieldNames } from "../../../content/cloneContentValues.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";
import { requiredEntityBinding, requiredString } from "./nodeInputs.js";
import { checkableName, validateEntityBinding } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file The core "Clone data" workflow node: reads one record through the ContentResolver with
 * the job's execution identity, turns it into the values of a NEW record (cloneContentValues:
 * identity, audit and create-assigned values dropped, nested sub-record ids regenerated, tenant
 * kept, references shallow), applies the `set` / `unset` alterations and publishes the result
 * for a Create node's `content` input. Writes nothing — saving the copy is the Create node's job.
 */

const NODE_LABEL = "Clone node";

/** The `set` input: field → value overrides (an absent/empty value sets nothing). */
function setInput(inputs: Record<string, unknown>): Record<string, unknown> {
    const value = inputs.set;
    if (value === undefined || value === null || value === "") { return {}; }
    if (typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`${NODE_LABEL} input \`set\` must be an object of field → value`);
    }
    return value as Record<string, unknown>;
}

/** The `unset` input: field names to clear (a single name is tolerated). */
function unsetInput(inputs: Record<string, unknown>): string[] {
    const value = inputs.unset;
    if (value === undefined || value === null || value === "") { return []; }
    const entries = Array.isArray(value) ? value : [value];
    return entries.map((entry) => {
        if (typeof entry !== "string" || entry.length === 0) {
            throw new Error(`${NODE_LABEL} input \`unset\` must be a list of field names`);
        }
        return entry;
    });
}

/** The fields `set` / `unset` may name, from the entity's content schema — undefined while the
 *  schema is not loaded (save-time checks skip then; validateEntityBinding owns unknown names). */
function knownFieldNames(bundle: string, entity: string): Set<string> | undefined {
    try {
        return cloneableFieldNames(ContentService.getInstance().getContentSchemaByName(bundle, entity));
    } catch {
        return undefined;
    }
}

function unknownFieldMessage(name: string, input: "set" | "unset", bundle: string, entity: string): string {
    return `the field "${name}" in \`${input}\` is not a field of ${bundle}/${entity} that a clone can carry`;
}

/**
 * Clones ONE content record — the read goes through the ContentResolver with the job's
 * execution identity, so the Provider layer enforces the runAs read permission and field masks
 * (an unreadable field is simply not part of the clone). Wire `content` into a Create node to
 * save the copy; `source` is the original as read.
 *
 * Inputs: `id` (hid of the source record), `set` (top-level field → value overrides, expressions
 * allowed, taken as given; an empty value clears the field) and `unset` (top-level field names
 * cleared on the clone). `unset` runs first, so a field named in both ends up with the `set`
 * value.
 */
export class CloneContentNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.clone,
        group: "data",
        label: "Clone data",
        description: "Copy a content record's values for a Create node (identity and audit fields dropped)",
        icon: "content_copy",
    };

    public override readonly summary = ["{config.bundle}/{config.entity}"];

    public override readonly configurationSchema = {
        bundle: bundleBindingField(),
        entity: entityBindingField(),
    };

    public override readonly inputSchema = {
        id: field("id", "string", "Id", { description: "Hid of the record to clone" }),
        set: field("set", "unknown", "Set fields", {
            optional: true,
            description: "Values the clone gets instead of the original's (expressions allowed); an empty value clears the field",
        }),
        unset: field("unset", "multiple", "Clear fields", {
            optional: true,
            description: "Fields the clone leaves empty",
            items: field("fieldName", "string", "Field name"),
        }),
    };

    public override readonly outputSchema = {
        content: field("content", "unknown", "Clone", { description: "The clone's values — wire them into a Create node's content" }),
        source: field("source", "unknown", "Source", { description: "The original record" }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateEntityBinding(workflow, node);
        const { bundle, entity } = (node.config ?? {}) as { bundle?: unknown; entity?: unknown };
        if (!checkableName(bundle) || !checkableName(entity)) { return; }
        const known = knownFieldNames(bundle, entity);
        if (!known) { return; }

        // Only statically written names are checkable — a whole-input expression or a
        // `{{…}}` name resolves at runtime (and is checked there).
        const inputs = (node.inputs ?? {}) as { set?: unknown; unset?: unknown };
        const named: Array<{ name: string; input: "set" | "unset" }> = [];
        if (inputs.set && typeof inputs.set === "object" && !Array.isArray(inputs.set)) {
            for (const name of Object.keys(inputs.set)) { named.push({ name, input: "set" }); }
        }
        for (const name of Array.isArray(inputs.unset) ? inputs.unset : []) {
            named.push({ name, input: "unset" });
        }
        for (const { name, input } of named) {
            if (!checkableName(name) || known.has(name)) { continue; }
            throw new Error(`Workflow "${workflow.name}": node "${node.id}": ${unknownFieldMessage(name, input, bundle, entity)}`);
        }
    }

    public async execute({ config, inputs, user }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { bundle, entity } = requiredEntityBinding(NODE_LABEL, config);
        const id = requiredString(NODE_LABEL, inputs, "id");
        const set = setInput(inputs);
        const unset = unsetInput(inputs);

        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const known = cloneableFieldNames(schema);
        for (const name of unset) {
            if (!known.has(name)) { throw new Error(`${NODE_LABEL}: ${unknownFieldMessage(name, "unset", bundle, entity)}`); }
        }
        for (const name of Object.keys(set)) {
            if (!known.has(name)) { throw new Error(`${NODE_LABEL}: ${unknownFieldMessage(name, "set", bundle, entity)}`); }
        }

        let source: IValues | undefined;
        try {
            source = await ContentResolver.getInstance().getContentById({ user, bundle, entity, id });
        } catch (e) {
            throw new Error(`${NODE_LABEL} could not read ${bundle}/${entity} record ${id}: ${(e as Error).message}`, { cause: e });
        }
        // Guarded entities answer an unreadable record with nothing at all.
        if (!source) {
            throw new Error(`${NODE_LABEL} could not read ${bundle}/${entity} record ${id}: not found or not readable`);
        }

        const content = cloneContentValues(schema, source) as Record<string, unknown>;
        for (const name of unset) { delete content[name]; }
        for (const [name, value] of Object.entries(set)) {
            if (value === undefined || value === null || value === "") { delete content[name]; } else { content[name] = value; }
        }
        return { outputs: { content, source } };
    }
}
