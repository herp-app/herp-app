import type { IFilter } from "../../../filters/Filter.js";
import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import { bundleBindingField, entityBindingField, field } from "./nodeFields.js";
import { requiredEntityBinding } from "./nodeInputs.js";
import { validateEntityBinding } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

export interface IFetchListNodeConfig {
    /** Bundle name (e.g. "his"). */
    bundle?: string;
    /** Entity name (e.g. "orders"). */
    entity?: string;
    limit?: number;
    /** Entity field to sort by; resolver default (newest first) when empty. */
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    /** Resolve references this many levels deep; absent = hids stay plain. */
    populateLevel?: number;
}

/**
 * Fetches a LIST of content records through the ContentResolver with the
 * job's execution identity (Provider layer enforces the runAs permissions).
 * Single records are the Fetch-data node's job — the split keeps the config
 * surfaces clean: a list needs `limit`, never an `id`.
 */
export class FetchListNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.fetchList,
        group: "data",
        label: "Fetch list",
        description: "Load a filtered list of content records into the context",
        icon: "downloading",
    };

    public override readonly summary = ["{config.bundle}/{config.entity}"];

    public override readonly configurationSchema = {
        bundle: bundleBindingField(),
        entity: entityBindingField(),
        limit: field("limit", "number", "Limit", { optional: true, options: { min: 1 } }),
        populateLevel: field("populateLevel", "number", "Populate level", {
            optional: true,
            options: { min: 1, max: 3 },
            description: "Resolve references this many levels deep (1 embeds referenced records); empty = hids stay plain",
        }),
        sortBy: field("sortBy", "string", "Sort by", {
            optional: true,
            description: "Entity field name to sort by; empty = newest first",
        }),
        sortOrder: field("sortOrder", "enumeration", "Sort order", {
            optional: true,
            items: { asc: "Ascending", desc: "Descending" },
            defaultValue: "asc",
        }),
    };

    public override readonly inputSchema = {
        // fieldType `filter` renders the entity filter builder in the designer
        // (filterSchema injected from the bundle/entity binding at render time).
        filter: field("filter", "filter", "Filter", {
            description: "herp filter object; condition values may contain {{...}} expressions",
            optional: true,
        }),
    };

    public override readonly outputSchema = {
        items: field("items", "unknown", "Items", { description: "The fetched records", optional: true }),
        length: field("length", "number", "Length", { optional: true }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        validateEntityBinding(workflow, node);
    }

    public async execute({ config, inputs, user }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { bundle, entity } = requiredEntityBinding("Fetch list node", config);
        const { limit, sortBy, sortOrder, populateLevel } = config as IFetchListNodeConfig;
        const filter = (inputs.filter ?? undefined) as IFilter | undefined;
        const sort = typeof sortBy === "string" && sortBy.trim().length > 0
            ? { [sortBy.trim()]: sortOrder === "desc" ? -1 as const : 1 as const }
            : undefined;
        const result = await ContentResolver.getInstance().findContent({ user, bundle, entity, filter, limit, sort, populateLevel });
        return { outputs: { items: result.data, length: result.length } };
    }
}
