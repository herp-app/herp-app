import type { IFilter } from "../../../filters/Filter.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";

export interface IFetchNodeConfig {
    /** Bundle name (e.g. "his"). */
    bundle?: string;
    /** Entity name (e.g. "orders"). */
    entity?: string;
    /** "single" fetches by id/first match; "multiple" returns a list. */
    mode?: "single" | "multiple";
    limit?: number;
}

/**
 * Fetches content through the ContentResolver with the job's execution
 * identity — the Provider layer enforces the runAs permissions, so a job can
 * never read data its user may not (plan: engine talks to the system only
 * through Providers).
 *
 * Inputs: `id` (single fetch by hid) or `filter` (herp filter object; single
 * mode returns the first match).
 */
export class FetchNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: "workflow/data/fetch",
        group: "data",
        label: "Fetch data",
        description: "Load one or many content records into the context",
        icon: "download",
    };

    public async execute({ config, inputs, user, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const { bundle, entity, mode = "single", limit } = config as IFetchNodeConfig;
        if (!bundle || !entity) {
            throw new Error("Fetch node requires bundle and entity in its configuration");
        }

        if (inputs.id !== undefined && inputs.id !== null && typeof inputs.id !== "string") {
            throw new Error("Fetch node input `id` must be a string");
        }
        const id = typeof inputs.id === "string" && inputs.id.length > 0 ? inputs.id : undefined;
        if (mode === "single" && id) {
            const content = await ContentResolver.getInstance().getContentById({ user, bundle, entity, id });
            return { outputs: { content } };
        }

        const filter = (inputs.filter ?? undefined) as IFilter | undefined;
        const result = await ContentResolver.getInstance().findContent({
            user, bundle, entity, filter,
            limit: mode === "single" ? 1 : limit,
        });

        if (mode === "single") {
            const content = result.data[0];
            if (!content) log("warning", `Fetch matched no ${bundle}/${entity} record`);
            return { outputs: { content } };
        }
        return { outputs: { items: result.data, length: result.length } };
    }
}
