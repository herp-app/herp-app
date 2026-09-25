import type HerpConnect from "herp-connect";
import type { IValues } from "herp-types";

export type AiTaskKind = "search" | "list" | "get" | "create" | "workflow";

/** An aiTask document as authored by an admin — one MCP tool definition. */
export interface IAiTask extends IValues {
    _hid: string;
    name: string;
    label?: string;
    description?: string;
    kind: AiTaskKind;
    targetBundle: string;
    targetEntity: string;
    outputFields?: string[];
    populate?: string[];
    filterFields?: string[];
    resultLimit?: number;
    enabled?: boolean;
}

const BUNDLE = "mcp";
const ENTITY = "aiTask";

// Task definitions change rarely but are read on every MCP request; a short
// cache keeps the per-request overhead at one content call every few seconds.
const CACHE_TTL_MS = 15_000;
let cache: { tasks: IAiTask[]; loadedAt: number } | undefined;

/**
 * All enabled task definitions, read with the app's own connector (the only
 * content the app touches under its own identity).
 */
export async function loadEnabledTasks(connector: HerpConnect): Promise<IAiTask[]> {
    if (cache && Date.now() - cache.loadedAt < CACHE_TTL_MS) {
        return cache.tasks;
    }

    const result = await connector.content.listRaw<IAiTask>(BUNDLE, ENTITY, {
        filter: JSON.stringify({ _hid: "", fields: { enabled: { $eq: true }, deleted: { $ne: true } } }),
        limit: 200,
    });

    cache = { tasks: result.data, loadedAt: Date.now() };
    return cache.tasks;
}
