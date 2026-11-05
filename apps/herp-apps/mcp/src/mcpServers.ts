import { McpServer, type RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type HerpConnect from "herp-connect";
import { taskMode, type IAiTask } from "./taskRegistry.js";
import { runGetTask, runListTask, runSearchTask } from "./taskRunner.js";

/**
 * @file Builds the MCP servers of the app. The user server gets one tool per enabled aiTask. A tool
 * runs with the connector it is given, so with the identity of the caller, and its inputs follow the
 * kind the block of the task chose. `visible` hides tools from a tool list. A task whose name cannot
 * be a tool name, or that holds no kind, is skipped. The admin server has no tools yet.
 */

type ToolResult = {
    content: Array<{ type: "text"; text: string }>;
    isError?: boolean;
};

function textResult(data: unknown): ToolResult {
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function errorResult(error: unknown): ToolResult {
    const message = error instanceof Error ? error.message : String(error);
    return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
}

/** The user-facing server: one tool per enabled task, run with the caller's identity. */
export function buildUserServer(tasks: IAiTask[], connector: HerpConnect, visible?: ReadonlySet<string>): McpServer {
    const server = new McpServer({ name: "herp", version: "1.0.0" });
    const names = new Set<string>();

    for (const task of tasks) {
        // First of a name wins, the own tenant's come first; a second registerTool would throw.
        if (names.has(task.name)) continue;
        // The server keeps its tools in a plain object, so an inherited key reads as taken there too.
        if (task.name in Object.prototype) {
            console.warn(`aiTask "${task.name}": that name cannot be a tool name, skipped`);
            continue;
        }
        const tool = registerTask(server, task, connector);
        if (!tool) continue;
        names.add(task.name);
        // Hidden, not absent: a server whose tools are all hidden still answers tools/list.
        if (visible && !visible.has(task._hid)) tool.disable();
    }

    return server;
}

function registerTask(server: McpServer, task: IAiTask, connector: HerpConnect): RegisteredTool | undefined {
    const title = task.label ?? task.name;
    const description = task.description ?? title;
    const mode = taskMode(task);

    switch (mode?.kind) {
        case "search": {
            const search = mode.search;
            return server.registerTool(
                task.name,
                {
                    title,
                    description,
                    inputSchema: {
                        query: z.string().min(1).describe("Free-text search, e.g. a name, number or topic"),
                    },
                },
                async ({ query }) => {
                    try {
                        return textResult(await runSearchTask(connector, task, search, query));
                    } catch (error) {
                        return errorResult(error);
                    }
                },
            );
        }
        case "list": {
            const list = mode.list;
            const filterFields = list.filterFields ?? [];
            if (filterFields.length === 0) {
                console.warn(`aiTask "${task.name}": kind "list" needs at least one filter field — skipped`);
                return undefined;
            }
            // One named, optional parameter per allowed field: small models fill
            // named parameters reliably, free-form filter syntax they do not. Models
            // filling every parameter send null for the unused ones, which counts as left out.
            const inputSchema = Object.fromEntries(
                filterFields.map((field) => [
                    field,
                    z.union([z.string(), z.number(), z.boolean()]).nullish().describe(`Exact match on "${field}"`),
                ]),
            );
            return server.registerTool(
                task.name,
                {
                    title,
                    description: `${description} Provide at least one of: ${filterFields.join(", ")}.`,
                    inputSchema,
                },
                async (filters) => {
                    try {
                        return textResult(await runListTask(connector, task, list, filters as Record<string, unknown>));
                    } catch (error) {
                        return errorResult(error);
                    }
                },
            );
        }
        case "get":
            return server.registerTool(
                task.name,
                {
                    title,
                    description,
                    inputSchema: {
                        hid: z.string().min(1).describe(`The _hid of the ${task.targetEntity} document to fetch`),
                    },
                },
                async ({ hid }) => {
                    try {
                        return textResult(await runGetTask(connector, task, hid));
                    } catch (error) {
                        return errorResult(error);
                    }
                },
            );
        default:
            console.warn(`aiTask "${task.name}": no kind chosen (search, list or get) — skipped`);
            return undefined;
    }
}

/**
 * The admin server. Its endpoint works and is switched on by `app.adminTools`,
 * but the server has no tools yet. Tools that read schemas and write config
 * through migrations are not built.
 */
export function buildAdminServer(_connector: HerpConnect): McpServer {
    return new McpServer({ name: "herp-admin", version: "1.0.0" });
}
