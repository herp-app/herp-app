import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import EntityService from "../../../entities/EntityService.js";
import { field } from "./nodeFields.js";
import { requiredString } from "./nodeInputs.js";
import { checkableName } from "./configValidation.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 50;

/** The configured `bundle/entity` type keys — invalid/expression rows drop. */
function typeKeys(raw: unknown): string[] {
    const rows = Array.isArray(raw) ? raw : [];
    const keys: string[] = [];
    for (const row of rows) {
        if (!row || typeof row !== "object") { continue; }
        const { bundle, entity } = row as { bundle?: unknown; entity?: unknown };
        if (typeof bundle !== "string" || typeof entity !== "string") { continue; }
        if (bundle.length === 0 || entity.length === 0 || bundle.includes("{{") || entity.includes("{{")) { continue; }
        const key = `${bundle}/${entity}`;
        if (!keys.includes(key)) { keys.push(key); }
    }
    return keys;
}

/**
 * Free-text search across content types — the workflow-side counterpart of
 * the global (cmd+k) search, routed through ContentResolver.search with the
 * job's execution identity: per-type read permissions and tenant filters
 * apply exactly like interactive searches, unreadable types are silently
 * skipped. The entity must be search-enabled in its configuration to yield
 * hits. Results are identities (fuzzy matches, relevance-ordered) — `hids`
 * feeds `$in` filters (e.g. a duplicate-check ask-user form), fetch nodes
 * load full records when needed.
 */
export class SearchContentNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.search,
        group: "data",
        label: "Search content",
        description: "Free-text search across selected content types (global-search engine)",
        icon: "search",
    };

    public override readonly summary = ["{inputs.query}"];

    public override readonly configurationSchema = {
        types: field("types", "multiple", "Content types", {
            description: "Types to search; empty = every search-enabled type",
            optional: true,
            items: field("type", "document", "Type", {
                fields: {
                    bundle: field("bundle", "reference", "Bundle", {
                        reference: { type: "Bundle" },
                        options: { valueKey: "name" },
                    }),
                    entity: field("entity", "reference", "Entity", {
                        reference: { type: "Entity" },
                        options: { valueKey: "name" },
                    }),
                },
            }),
        }),
        limit: field("limit", "number", "Limit", {
            optional: true,
            defaultValue: DEFAULT_LIMIT,
            description: "Maximum hits (default 5, cap 50) — keep small: fuzzy search almost always finds something",
        }),
    };

    public override readonly inputSchema = {
        query: field("query", "string", "Query", { description: "Free-text search term; expressions allowed" }),
    };

    public override readonly outputSchema = {
        hits: field("hits", "unknown", "Hits", { description: "Relevance-ordered identities ({_hid, _type})" }),
        hids: field("hids", "unknown", "Hit hids", { description: "Just the hids — feeds $in filters" }),
        total: field("total", "number", "Total", { description: "Total matches (beyond the limit)" }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        // The nested type rows carry bundle/entity names — statically bound
        // rows must point at existing entities.
        const types = (node.config as { types?: unknown } | undefined)?.types;
        for (const row of Array.isArray(types) ? types : []) {
            const { bundle, entity } = (row ?? {}) as { bundle?: unknown; entity?: unknown };
            if (!checkableName(bundle) || !checkableName(entity)) { continue; }
            if (!EntityService.getInstance().getEntityByName(bundle, entity)) {
                throw new Error(`Workflow "${workflow.name}": node "${node.id}" searches the unknown entity `
                    + `"${entity}" in bundle "${bundle}"`);
            }
        }
    }

    public async execute({ config, inputs, user, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const query = requiredString("Search node", inputs, "query");
        const types = typeKeys(config.types);
        const rawLimit = typeof config.limit === "number" && config.limit > 0 ? Math.floor(config.limit) : DEFAULT_LIMIT;
        const limit = Math.min(rawLimit, MAX_LIMIT);

        const result = await ContentResolver.getInstance().search({
            user,
            q: query,
            ...(types.length > 0 ? { types } : {}),
            limit,
            page: 1,
        });
        const hits = result.hits.map((hit) => ({ _hid: String(hit._hid), _type: String(hit._type) }));
        log("info", `Search "${query}" (${types.length > 0 ? types.join(", ") : "all types"}): ${result.total} match(es), ${hits.length} returned`);
        return {
            outputs: {
                hits,
                hids: hits.map((hit) => hit._hid),
                total: result.total,
            },
        };
    }
}
