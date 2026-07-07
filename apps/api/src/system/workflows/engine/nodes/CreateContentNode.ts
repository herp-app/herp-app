import type { IValues } from "../../../fields/BaseCollection.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import { field } from "./nodeFields.js";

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
        id: "workflow/data/create",
        group: "data",
        label: "Create data",
        description: "Create a content record",
        icon: "add_circle",
    };

    public override readonly configurationSchema = {
        bundle: field("bundle", "string", "Bundle"),
        entity: field("entity", "string", "Entity"),
    };

    public override readonly inputSchema = {
        content: field("content", "unknown", "Content", { description: "The record's values (expressions allowed)" }),
    };

    public override readonly outputSchema = {
        content: field("content", "unknown", "Created content"),
    };

    public async execute({ config, inputs, context, user }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { bundle, entity } = config as IContentNodeConfig;
        if (!bundle || !entity) {
            throw new Error("Create node requires bundle and entity in its configuration");
        }
        const values = inputs.content;
        if (!values || typeof values !== "object" || Array.isArray(values)) {
            throw new Error("Create node requires a `content` object input");
        }

        // Tenant scope: an explicit tenant in the content input wins, else the
        // trigger's ambient tenant — mirroring what every REST mutation passes.
        const explicitTenant = (values as IValues).tenant;
        const triggerTenant = context.data.trigger.tenant;
        const tenant = explicitTenant !== undefined && explicitTenant !== null
            ? String(explicitTenant)
            : (typeof triggerTenant === "string" ? triggerTenant : undefined);

        const content = await ContentResolver.getInstance().createContent({
            user, bundle, entity,
            content: values as IValues,
            tenant,
        });
        return { outputs: { content } };
    }
}
