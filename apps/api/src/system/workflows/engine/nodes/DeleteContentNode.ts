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
 * Soft-deletes a content record through the ContentResolver with the job's
 * execution identity. Inputs: `id` (content hid).
 */
export class DeleteContentNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.delete,
        group: "data",
        label: "Delete data",
        description: "Delete a content record",
        icon: "delete",
    };

    public override readonly summary = ["{config.bundle}/{config.entity}"];

    public override readonly configurationSchema = {
        bundle: bundleBindingField(),
        entity: entityBindingField(),
    };

    public override readonly inputSchema = {
        id: field("id", "string", "Id", { description: "Hid of the record to delete" }),
    };

    public override readonly outputSchema = {
        content: field("content", "unknown", "Deleted content"),
        deleted: field("deleted", "boolean", "Deleted"),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateEntityBinding(workflow, node);
    }

    public async execute({ config, inputs, context, user }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { bundle, entity } = requiredEntityBinding("Delete node", config);
        const id = requiredString("Delete node", inputs, "id");

        // Forward the trigger's ambient tenant (cross-tenant guard parity).
        const content = await ContentResolver.getInstance().deleteContent({
            user, bundle, entity, id,
            tenant: ambientTenant(context),
        });
        // The resolver's tenant guard refuses silently (returns undefined).
        if (!content) {
            throw new Error(`Delete of ${id} was refused (not found or foreign tenant)`);
        }
        return { outputs: { content, deleted: true } };
    }
}
