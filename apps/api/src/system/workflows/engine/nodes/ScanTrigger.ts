import type { IField, IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeTypeMeta } from "../NodeType.js";
import {
    SCAN_CODE_KEY_MAX_LENGTH,
    SCAN_CODE_MAX_BYTES,
    isScanTriggerKey,
} from "herp-core";
import {
    WORKFLOW_NODE_TYPES,
    parseWorkflowUserForm,
    workflowUserFormSchema,
} from "herp-types";
import { WorkflowTriggerNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { validateKeyedTrigger } from "./configValidation.js";
import WorkflowUserFormSchema from "../../tasks/WorkflowUserFormSchema.js";

/**
 * @file Trigger node type `workflow/trigger/scan`: fired when a phone scans a printed herp scan
 * code (`herp-core` `scanCode.ts`) that names this workflow and the node's key. The optional
 * payload schema is the only validation of the code's payload `d`; the validated values become
 * `context.trigger.data` (source `scan`). Payload fields are limited to flat types a code can
 * carry: scalars, references, enumerations and their multiples.
 */

/** Scalar field types a scan payload may declare (a printed code carries flat values only). */
const SCAN_PAYLOAD_SCALAR_TYPES: ReadonlySet<string> = new Set([
    "string", "number", "boolean", "date", "dateOnly", "percentage", "phone",
    "enumeration", "vocabulary", "reference",
]);

/**
 * Item types a `multiple` payload field may hold: a code carries lists only as string lists
 * (`ScanCodeValue`), so number, percentage and boolean items could never be filled.
 */
const SCAN_PAYLOAD_LIST_ITEM_TYPES: ReadonlySet<string> = new Set([
    "string", "date", "dateOnly", "phone", "enumeration", "vocabulary", "reference",
]);

/** Why a payload field cannot travel in a scan code, or undefined when it can. */
function payloadFieldProblem(name: string, definition: IField): string | undefined {
    const fieldType = String(definition.fieldType);
    if (SCAN_PAYLOAD_SCALAR_TYPES.has(fieldType) || fieldType === "referenceMultiple") { return undefined; }
    if (fieldType === "multiple") {
        const items = (definition as IField & { items?: unknown }).items;
        const itemType = items && typeof items === "object" ? String((items as { fieldType?: unknown }).fieldType) : "";
        if (SCAN_PAYLOAD_LIST_ITEM_TYPES.has(itemType)) { return undefined; }
        return `the payload field "${name}" is a list of ${itemType || "unknown"} values — a scan code `
            + "carries lists only as text, so lists may only hold string, date, phone, reference or enumeration values";
    }
    return `the payload field "${name}" has the type ${fieldType} — a scan code carries only `
        + "scalar, reference and enumeration fields and lists of them";
}

/**
 * The validation schema of a scan trigger's `payloadSchema`, or undefined when the node
 * declares no payload field — absent, `{}`, or a form without fields (the designer's payload
 * editor writes a field-less blob when every field is removed; payload is optional, unlike an
 * askUser form). Throws on an unreadable or broken form; with `checkFieldTypes`, also on a
 * field a scan code cannot carry (save time — runtime only needs the schema).
 */
export function scanPayloadSchema(raw: unknown, options: { checkFieldTypes?: boolean } = {}): WorkflowUserFormSchema | undefined {
    const parsed = parseWorkflowUserForm(raw);
    if (parsed?.kind === "empty") { return undefined; }
    // Throws on broken field references inside a blob.
    const declared = parsed ? workflowUserFormSchema(parsed) : undefined;
    if (declared && Object.keys(declared).length === 0) { return undefined; }
    // The type gate first: its message names the field, a field's own
    // definition check (in fromConfig) would only name the field type.
    if (options.checkFieldTypes && declared) {
        for (const [name, definition] of Object.entries(declared)) {
            const problem = payloadFieldProblem(name, definition as IField);
            if (problem) { throw new Error(problem); }
        }
    }
    return WorkflowUserFormSchema.fromConfig(raw);
}

/**
 * Fired by a scanned herp scan code: the phone parses the code
 * (`parseScanCode`) and starts the workflow via POST /api/workflows/:id/trigger
 * with source "scan", the code's key as `trigger` and its payload as `data`.
 * Execute permissions are keyed like the other external triggers; the payload
 * is validated by `payloadSchema` (see WorkflowTriggerService.triggerExternal).
 */
export class ScanTrigger extends WorkflowTriggerNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.triggerScan,
        group: "trigger",
        label: "Scan trigger",
        description: "Fires when the phone app scans a printed herp code for this workflow",
        icon: "qr_code_scanner",
    };

    public override readonly summary = ["key: {config.key}"];

    public override readonly configurationSchema = {
        key: field("key", "string", "Key", {
            description: `Printed codes carry this key (1–${SCAN_CODE_KEY_MAX_LENGTH} characters of A-Z, a-z, 0-9, `
                + "\"_\", \".\" or \"-\"). Renaming it breaks every code printed so far",
        }),
        label: field("label", "string", "Label", {
            optional: true,
            description: "Name of the code, e.g. as the caption of a printed label (empty = the node label)",
        }),
        payloadSchema: field("payloadSchema", "schema", "Payload", {
            optional: true,
            description: "Fields a printed code may carry, validated on every scan (empty = the code carries "
                + "no payload). Only scalar, reference and enumeration fields and text-like lists of them; values are "
                + `user input and never resolved as expressions. A code holds at most ${SCAN_CODE_MAX_BYTES} bytes. `
                + "Unknown fields in a code are dropped; renaming or removing fields, or adding required "
                + "ones, breaks codes printed so far",
        }),
    };

    public override readonly outputSchema = {
        data: field("data", "unknown", "Payload", { description: "The code's payload, validated by the payload schema" }),
        actor: field("actor", "string", "Actor"),
        tenant: field("tenant", "string", "Tenant", { optional: true }),
        source: field("source", "string", "Source", {
            description: "How the run was started: scan (a printed herp code scanned by the phone app)",
        }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        const config = (node.config ?? {}) as { key?: unknown; label?: unknown; payloadSchema?: unknown };
        if (!isScanTriggerKey(config.key)) {
            throw new Error(`Workflow "${workflow.name}": scan trigger "${node.id}" needs a key of `
                + `1–${SCAN_CODE_KEY_MAX_LENGTH} characters of A-Z, a-z, 0-9, "_", "." or "-"`);
        }
        if (config.label !== undefined && config.label !== null && typeof config.label !== "string") {
            throw new Error(`Workflow "${workflow.name}": scan trigger "${node.id}" has a label that is not text`);
        }
        validateKeyedTrigger(workflow, node, "scan trigger");
        try {
            scanPayloadSchema(config.payloadSchema, { checkFieldTypes: true });
        } catch (error) {
            throw new Error(`Workflow "${workflow.name}": scan trigger "${node.id}": `
                + `${error instanceof Error ? error.message : String(error)}`);
        }
    }
}
