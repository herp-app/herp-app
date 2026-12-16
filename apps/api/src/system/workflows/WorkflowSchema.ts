import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IWorkflow } from "./Workflow.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Schema from "../schemas/Schema.js";
import Workflow from "./Workflow.js";
import FieldService from "../fields/FieldService.js";
import FieldBoolean from "../fields/fields/FieldBoolean.js";
import FieldNumber from "../fields/fields/FieldNumber.js";
import FieldEnumeration from "../fields/fields/FieldEnumeration.js";
import FieldString from "../fields/fields/FieldString.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldDocument from "../fields/fields/FieldDocument.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import { getFieldInstance } from "../fields/fields/index.js";
import { FEATURE_KEY } from "herp-types";

/**
 * @file The schema of workflow configuration documents: workflow settings (trigger policy,
 * priority, runAs, debug, cancellable, timeout, …), the node list and the control-flow edges.
 *
 * `feature` is the protected system field right after `bundle`. It names the feature of its bundle
 * the workflow belongs to, and a document of the core holds no such key. A load keeps the key, and
 * an update never changes a stored value.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * Schema for workflow configuration documents (`*.workflow.yml`).
 *
 * Edges carry control flow only; node inputs read data from the job context
 * via {{...}} expressions.
 */
export default class WorkflowSchema extends Schema {

    constructor() {
        super("Workflow");

        const sysConf = SystemConfigurationService.getInstance();
        this.setField("type", FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", "bundle")));
        this.setField(FEATURE_KEY, FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", FEATURE_KEY)));
        const nameDef = FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "workflow" } }));
        this.setField("label", FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", "description")));

        this.setField("icon", new FieldString({
            type: "field",
            bundle: BUNDLE,
            fieldType: "string",
            name: "icon",
            label: "Icon",
            description: "Material icon name shown in lists and menus",
            optional: true,
            // System iconInputWidget instance — populateSchemaWidgets expands
            // the hid to the full widget object, whose widgetType resolves to
            // the FieldStringIcon picker on the web.
            defaultInputWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e020",
        }));

        // Full tracing: per-node input/output snapshots + live context deltas.
        this.setField("debug", new FieldBoolean({
            type: "field",
            bundle: BUNDLE,
            fieldType: "boolean",
            name: "debug",
            label: "Debug",
            description: "Record per-node data snapshots in the traces of this workflow's jobs (trimmed to 64 KB each, 4 MB per job)",
            optional: true,
        }));

        // Suspends NEW runs while keeping the configuration and existing
        // jobs — triggers stop firing, manual starts are rejected.
        this.setField("disabled", new FieldBoolean({
            type: "field",
            bundle: BUNDLE,
            fieldType: "boolean",
            name: "disabled",
            label: "Disabled",
            description: "Suspend new runs (triggers and manual starts); configuration and existing jobs are kept",
            optional: true,
        }));

        // The assignees of a task may cancel it, which cancels the whole run (read at task creation).
        this.setField("cancellable", new FieldBoolean({
            type: "field",
            bundle: BUNDLE,
            fieldType: "boolean",
            name: "cancellable",
            label: "Cancellable",
            description: "The people a task of a run is assigned to may cancel it, e.g. after starting the workflow by mistake. "
                + "Cancelling ends the whole run; records it already created stay. Applies to tasks created after the change",
            optional: true,
        }));

        this.setField("concurrency", new FieldDocument({
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "concurrency",
            label: "Concurrency",
            optional: true,
            fields: {
                policy: {
                    type: "field", bundle: BUNDLE, fieldType: "enumeration", name: "policy", label: "Policy",
                    items: {
                        parallel: "Parallel",
                        queue: "Queue (chained)",
                        coalesce: "Queue, join a waiting run",
                        cancelRunning: "Cancel running",
                        drop: "Drop new",
                    },
                    description: "Queue, join a waiting run: like the queue, but a start joins a run of its key that the same trigger "
                        + "started and that has not begun yet. That run keeps the data of the first start, so use it for workflows "
                        + "that load what they work on",
                },
                key: {
                    type: "field", bundle: BUNDLE, fieldType: "string", name: "key", label: "Key",
                    description: "Expression resolving to a scope key (e.g. the triggering content); the policy applies per key",
                    optional: true,
                },
            },
        }));

        // Mass work in the background: the runner prefers normal jobs and keeps a slot free for them.
        this.setField("priority", new FieldEnumeration({
            type: "field",
            bundle: BUNDLE,
            fieldType: "enumeration",
            name: "priority",
            label: "Priority",
            description: "Background runs wait while normal runs wait and never take the last runner slot. "
                + "The runs they start and the workflows their writes trigger run in the background too, "
                + "e.g. recalculating many records after a change",
            optional: true,
            items: {
                normal: "Normal",
                background: "Background",
            },
        }));

        this.setField("timeout", new FieldNumber({
            type: "field",
            bundle: BUNDLE,
            fieldType: "number",
            name: "timeout",
            label: "Timeout",
            description: "Job timeout in seconds of active execution time (waiting time excluded)",
            optional: true,
            options: { min: 1 },
        }));

        // Reference to a user content — the web auto-renders the user picker
        // for Content__system__users and stores the hid string; the engine
        // keeps consuming the hid unchanged.
        this.setField("runAs", new FieldReference({
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "runAs",
            label: "Run as",
            description: "User hid the jobs run as; absent = the triggering user",
            optional: true,
            reference: {
                type: "Content__system__users",
            },
        }));

        this.setField("nodes", new FieldMultiple({
            type: "field",
            bundle: BUNDLE,
            fieldType: "multiple",
            name: "nodes",
            label: "Nodes",
            optional: true,
            // The designer always sends the complete graph and omits empty
            // optional keys (config/inputs/label/parent). The default
            // index-pairing update would graft the OLD node's keys at the
            // same array position onto an unrelated node after a
            // delete/reorder — the sent array must win as-is.
            options: { updateItems: "replace" },
            items: {
                type: "field",
                bundle: BUNDLE,
                fieldType: "document",
                name: "node",
                label: "Node",
                fields: {
                    id: { type: "field", bundle: BUNDLE, fieldType: "string", name: "id", label: "Id" },
                    nodeType: { type: "field", bundle: BUNDLE, fieldType: "string", name: "nodeType", label: "Node type" },
                    label: { type: "field", bundle: BUNDLE, fieldType: "string", name: "label", label: "Label", optional: true },
                    comment: {
                        type: "field", bundle: BUNDLE, fieldType: "string", name: "comment", label: "Comment",
                        description: "Author note shown on the canvas node — the \"why\" of this node",
                        optional: true,
                    },
                    position: {
                        type: "field", bundle: BUNDLE, fieldType: "document", name: "position", label: "Position", optional: true,
                        fields: {
                            x: { type: "field", bundle: BUNDLE, fieldType: "number", name: "x", label: "X" },
                            y: { type: "field", bundle: BUNDLE, fieldType: "number", name: "y", label: "Y" },
                        },
                    },
                    // Canvas size of loop containers (manually resizable in
                    // the designer); ignored by the engine.
                    width: {
                        type: "field", bundle: BUNDLE, fieldType: "number", name: "width", label: "Width", optional: true,
                    },
                    height: {
                        type: "field", bundle: BUNDLE, fieldType: "number", name: "height", label: "Height", optional: true,
                    },
                    // Untyped here (runtime placeholder): the real schemas come
                    // from the referenced node type and are validated by the
                    // engine/designer, not by this config schema.
                    config: {
                        type: "field", bundle: BUNDLE, fieldType: "unknown", name: "config", label: "Configuration",
                        description: "Design-time settings, validated against the node type's configuration schema",
                        optional: true,
                    },
                    inputs: {
                        type: "field", bundle: BUNDLE, fieldType: "unknown", name: "inputs", label: "Inputs",
                        description: "Runtime inputs; values may contain {{...}} expressions against the job context",
                        optional: true,
                    },
                    parent: {
                        type: "field", bundle: BUNDLE, fieldType: "string", name: "parent", label: "Parent",
                        description: "Id of the container node (loop) this node belongs to; absent = top level",
                        optional: true,
                    },
                },
            },
        }));

        this.setField("edges", new FieldMultiple({
            type: "field",
            bundle: BUNDLE,
            fieldType: "multiple",
            name: "edges",
            label: "Edges",
            optional: true,
            // Same as nodes: `fromBranch` is omitted for the default branch,
            // index-pairing would resurrect another edge's branch onto it.
            options: { updateItems: "replace" },
            items: {
                type: "field",
                bundle: BUNDLE,
                fieldType: "document",
                name: "edge",
                label: "Edge",
                fields: {
                    from: { type: "field", bundle: BUNDLE, fieldType: "string", name: "from", label: "From" },
                    fromBranch: {
                        type: "field", bundle: BUNDLE, fieldType: "string", name: "fromBranch", label: "From branch",
                        description: "Named output branch of the source node; defaults to \"default\"",
                        optional: true,
                    },
                    to: { type: "field", bundle: BUNDLE, fieldType: "string", name: "to", label: "To" },
                },
            },
        }));
    }

    build(data: IWorkflow, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Workflow {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new Workflow(fieldsValues.values as IWorkflow, this);
    }
}
