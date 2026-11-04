import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type HerpConnect from "herp-connect";
import type { IAiTask } from "./taskRegistry.js";
import { runGetTask, runListTask, runSearchTask } from "./taskRunner.js";

/**
 * @file Builds the MCP servers of the app. The user server gets one tool per
 * enabled aiTask. The admin server has no tools yet.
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
export function buildUserServer(tasks: IAiTask[], connector: HerpConnect): McpServer {
    const server = new McpServer({ name: "herp", version: "1.0.0" });

    for (const task of tasks) {
        registerTask(server, task, connector);
    }

    return server;
}

function registerTask(server: McpServer, task: IAiTask, connector: HerpConnect): void {
    const title = task.label ?? task.name;
    const description = task.description ?? title;

    switch (task.kind) {
        case "search":
            server.registerTool(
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
                        return textResult(await runSearchTask(connector, task, query));
                    } catch (error) {
                        return errorResult(error);
                    }
                },
            );
            break;
        case "list": {
            const filterFields = task.filterFields ?? [];
            if (filterFields.length === 0) {
                console.warn(`aiTask "${task.name}": kind "list" needs at least one filter field — skipped`);
                break;
            }
            // One named, optional parameter per allowed field: small models fill
            // named parameters reliably, free-form filter syntax they do not.
            const inputSchema = Object.fromEntries(
                filterFields.map((field) => [
                    field,
                    z.union([z.string(), z.number(), z.boolean()]).optional().describe(`Exact match on "${field}"`),
                ]),
            );
            server.registerTool(
                task.name,
                {
                    title,
                    description: `${description} Provide at least one of: ${filterFields.join(", ")}.`,
                    inputSchema,
                },
                async (filters) => {
                    try {
                        return textResult(await runListTask(connector, task, filters as Record<string, unknown>));
                    } catch (error) {
                        return errorResult(error);
                    }
                },
            );
            break;
        }
        case "get":
            server.registerTool(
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
            break;
        default:
            console.warn(`aiTask "${task.name}": kind "${task.kind}" is not implemented yet — skipped`);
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
