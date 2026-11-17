import type { IFilter } from "../../../filters/Filter.js";
import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";
import { optionalString, requiredEntityBinding } from "./nodeInputs.js";
import { validateEntityBinding } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/** @file The Fetch workflow node: loads one content record with the job's user, by hid or by filter. */

export interface IFetchNodeConfig {
    /** Bundle name (e.g. "his"). */
    bundle?: string;
    /** Entity name (e.g. "orders"). */
    entity?: string;
    /** Resolve references this many levels deep (1 embeds the referenced
     *  records); absent = hids stay plain. */
    populateLevel?: number;
}

/**
 * Fetches ONE content record through the ContentResolver with the job's
 * execution identity — the Provider layer enforces the runAs permissions, so
 * a job can never read data its user may not. The engine reaches the system
 * only through Providers. Lists are the Fetch-list node's job.
 *
 * Inputs: `id` (fetch by hid) or `filter` (herp filter object; the FIRST
 * match is fetched).
 */
export class FetchNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.fetch,
        group: "data",
        label: "Fetch data",
        description: "Load one content record into the context (by id or first filter match)",
        icon: "download",
    };

    public override readonly summary = ["{config.bundle}/{config.entity}"];

    public override readonly configurationSchema = {
        bundle: bundleBindingField(),
        entity: entityBindingField(),
        populateLevel: field("populateLevel", "number", "Populate level", {
            optional: true,
            options: { min: 1, max: 3 },
            description: "Resolve references this many levels deep (1 embeds referenced records); empty = hids stay plain",
        }),
    };

    public override readonly inputSchema = {
        id: field("id", "string", "Id", { description: "Content hid to fetch", optional: true }),
        // fieldType `filter` renders the entity filter builder in the designer
        // (the web injects `filterSchema` from the node's bundle/entity config
        // binding at render time — it cannot be static here). The stored value
        // stays the herp filter object the engine consumes today.
        filter: field("filter", "filter", "Filter", {
            description: "herp filter object; the first match is fetched. Condition values may contain {{...}} expressions",
            optional: true,
        }),
    };

    public override readonly outputSchema = {
        content: field("content", "unknown", "Content", { description: "The fetched record", optional: true }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateEntityBinding(workflow, node);
    }

    public async execute({ config, inputs, user, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { bundle, entity } = requiredEntityBinding("Fetch node", config);
        const { populateLevel } = config as IFetchNodeConfig;
        const id = optionalString("Fetch node", inputs, "id");
        if (id) {
            const content = await ContentResolver.getInstance().getContentById({ user, bundle, entity, id, populateLevel });
            return { outputs: { content } };
        }

        const filter = (inputs.filter ?? undefined) as IFilter | undefined;
        const result = await ContentResolver.getInstance().findContent({ user, bundle, entity, filter, limit: 1, populateLevel });
        const content = result.data[0];
        if (!content) { log("warning", `Fetch matched no ${bundle}/${entity} record`); }
        return { outputs: { content } };
    }
}
