import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";

interface IContentNodeConfig {
    bundle?: string;
    entity?: string;
}

/**
 * Soft-deletes a content record through the ContentResolver with the job's
 * execution identity. Inputs: `id` (content hid).
 */
export class DeleteContentNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/data/delete",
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

    public async execute({ config, inputs, context, user }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { bundle, entity } = config as IContentNodeConfig;
        if (!bundle || !entity) {
            throw new Error("Delete node requires bundle and entity in its configuration");
        }
        const rawId = inputs.id;
        if (typeof rawId !== "string" || rawId.length === 0) {
            throw new Error("Delete node requires a string `id` input");
        }
        const id = rawId;

        // Forward the trigger's ambient tenant (cross-tenant guard parity).
        const triggerTenant = context.data.trigger.tenant;
        const content = await ContentResolver.getInstance().deleteContent({
            user, bundle, entity, id,
            tenant: typeof triggerTenant === "string" ? triggerTenant : undefined,
        });
        // The resolver's tenant guard refuses silently (returns undefined).
        if (!content) {
            throw new Error(`Delete of ${id} was refused (not found or foreign tenant)`);
        }
        return { outputs: { content, deleted: true } };
    }
}
