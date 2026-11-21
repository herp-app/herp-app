import type { IValues } from "../../../fields/BaseCollection.js";
import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { ICompensateArgs, INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";
import { ambientTenant, requiredEntityBinding } from "./nodeInputs.js";
import { validateEntityBinding } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import { hidOf } from "../../../utils/helper.js";

/**
 * @file The core "Create data" workflow node: creates one content record through the
 * ContentResolver with the job's execution identity and undoes it on a failed job
 * (compensation deletes the record again; the run keeps only its hid and tenant for that, and
 * names that hid in the leftovers of a job that ended without the undo).
 */

interface IContentNodeConfig {
    /** Bundle name (e.g. "his"). */
    bundle?: string;
    /** Entity name (e.g. "stockBookings"). */
    entity?: string;
}

/**
 * Creates a content record through the ContentResolver with the job's
 * execution identity — the Provider layer enforces the runAs permissions and
 * emits the content-change events (versions, indexing, and follow-up
 * workflow triggers all fire like for any user-made change).
 *
 * Inputs: `content` — the record's values; strings may carry {{...}}
 * expressions resolved against the job context.
 */
export class CreateContentNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.create,
        group: "data",
        label: "Create data",
        description: "Create a content record",
        icon: "add_circle",
    };

    /** Compensable (v1: the ONLY compensable node type — update/delete would
     *  need before-state snapshots): a failed job undoes the create by
     *  deleting the record again (best effort, no ACID). */
    public override readonly compensable: boolean = true;

    public override readonly summary = ["{config.bundle}/{config.entity}"];

    public override readonly configurationSchema = {
        bundle: bundleBindingField(),
        entity: entityBindingField(),
    };

    public override readonly inputSchema = {
        content: field("content", "unknown", "Content", { description: "The record's values (expressions allowed)" }),
    };

    public override readonly outputSchema = {
        content: field("content", "unknown", "Created content"),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateEntityBinding(workflow, node);
    }

    public async execute({ config, inputs, context, user }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { bundle, entity } = requiredEntityBinding("Create node", config);
        const values = inputs.content;
        if (!values || typeof values !== "object" || Array.isArray(values)) {
            throw new Error("Create node requires a `content` object input");
        }

        // Tenant scope: an explicit tenant in the content input wins, else the
        // trigger's ambient tenant — mirroring what every REST mutation passes.
        const explicitTenant = (values as IValues).tenant;
        const tenant = explicitTenant !== undefined && explicitTenant !== null
            ? String(explicitTenant)
            : ambientTenant(context);

        const content = await ContentResolver.getInstance().createContent({
            user, bundle, entity,
            content: values as IValues,
            tenant,
        });
        return { outputs: { content } };
    }

    /** The undo needs the created record's hid and tenant only — the full
     *  record (possibly large) would be stored on every run's trace. */
    public override compensationSnapshot(outputs: Record<string, unknown>): Record<string, unknown> {
        const created = outputs.content as IValues | undefined;
        const content: Record<string, unknown> = { _hid: hidOf(created) };
        if (created?.tenant !== undefined && created.tenant !== null) { content.tenant = hidOf(created.tenant) || String(created.tenant); }
        return { content };
    }

    /** The record the run created, named in the leftovers of a job that ended
     *  without undoing it. */
    public override compensationTarget(compensation: Record<string, unknown>): string | undefined {
        return hidOf(compensation.content) || undefined;
    }

    /** Undo the create: delete the record this run published as
     *  `outputs.content` — through the resolver with the job's execution
     *  identity. The undo tenant is the CREATED record's tenant (execute()
     *  may have written into an explicit tenant differing from the trigger's
     *  ambient one — deleting under the trigger tenant would be refused);
     *  the trigger tenant is only the fallback for records without one. */
    public override async compensate({ config, outputs, context, user }: ICompensateArgs): Promise<void> {
        const { bundle, entity } = config as IContentNodeConfig;
        const created = outputs.content as IValues | undefined;
        const id = created?._hid !== undefined && created?._hid !== null ? String(created._hid) : "";
        if (!bundle || !entity || !id) {
            throw new Error("the created record is unknown (missing outputs.content._hid)");
        }
        const createdTenant = created?.tenant;
        const triggerTenant = context.data.trigger.tenant;
        const tenant = typeof createdTenant === "string" && createdTenant !== ""
            ? createdTenant
            : (typeof triggerTenant === "string" ? triggerTenant : undefined);
        const deleted = await ContentResolver.getInstance().deleteContent({
            user, bundle, entity, id,
            tenant,
        });
        if (!deleted) {
            throw new Error(`delete of ${id} was refused (not found or foreign tenant)`);
        }
    }
}
