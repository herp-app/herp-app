import type { IValues } from "../../../fields/BaseCollection.js";
import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";
import { ambientTenant, requiredEntityBinding, requiredString } from "./nodeInputs.js";
import { validateEntityBinding } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * Updates a content record through the ContentResolver with the job's
 * execution identity (runAs permissions enforced, change events emitted).
 *
 * Inputs: `id` (content hid) and `content` (partial values to merge).
 */
export class UpdateContentNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.update,
        group: "data",
        label: "Update data",
        description: "Update a content record",
        icon: "edit",
    };

    public override readonly summary = ["{config.bundle}/{config.entity}"];

    public override readonly configurationSchema = {
        bundle: bundleBindingField(),
        entity: entityBindingField(),
        skipVersion: field("skipVersion", "boolean", "Record no version", {
            optional: true,
            description: "The write leaves no version in the record's history — for bookkeeping the workflow "
                + "writes back (totals, kept texts), not for changes a user should be able to trace",
        }),
    };

    public override readonly inputSchema = {
        id: field("id", "string", "Id", { description: "Hid of the record to update" }),
        content: field("content", "unknown", "Content", { description: "Partial values to merge (expressions allowed)" }),
    };

    public override readonly outputSchema = {
        content: field("content", "unknown", "Updated content"),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateEntityBinding(workflow, node);
    }

    public async execute({ config, inputs, context, user }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { bundle, entity } = requiredEntityBinding("Update node", config);
        const id = requiredString("Update node", inputs, "id");
        const values = inputs.content;
        if (!values || typeof values !== "object" || Array.isArray(values)) {
            throw new Error("Update node requires a `content` object input");
        }

        // Forward the trigger's ambient tenant so the resolver's cross-tenant
        // guard applies exactly like on the REST mutation path.
        const content = await ContentResolver.getInstance().updateContent({
            user, bundle, entity, id,
            content: values as IValues,
            tenant: ambientTenant(context),
            ...((config as { skipVersion?: unknown }).skipVersion === true ? { skipVersion: true } : {}),
        });
        // The resolver's tenant guard refuses silently (returns undefined).
        if (!content) {
            throw new Error(`Update of ${id} was refused (not found or foreign tenant)`);
        }
        return { outputs: { content } };
    }
}
