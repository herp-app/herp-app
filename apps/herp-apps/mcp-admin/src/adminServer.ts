import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type HerpConnect from "herp-connect";
import { registerGuidance, SERVER_INSTRUCTIONS } from "./guidance.js";
import { registerIntrospectionTools } from "./introspectionTools.js";
import { registerWriteTools } from "./writeTools.js";
import { registerContentTools } from "./contentTools.js";
import { registerAppDocsTools } from "./appDocsTools.js";

/**
 * @file Builds the MCP server of the app for one caller. Every tool runs on the connector it is
 * given, so with the api key of the caller and never with the app's own. The server holds the
 * introspection tools, which only read, the write tools of the configuration, the content tools
 * for records (no delete), the app docs tools, and the guidance: the instructions a client gets
 * with `initialize` and the prompt `setup`.
 */

/** The admin server for one caller. */
export function buildAdminServer(connector: HerpConnect): McpServer {
    const server = new McpServer({ name: "herp-admin", version: "1.0.0" }, { instructions: SERVER_INSTRUCTIONS });
    registerIntrospectionTools(server, connector);
    registerWriteTools(server, connector);
    registerContentTools(server, connector);
    registerAppDocsTools(server, connector);
    registerGuidance(server);
    return server;
}
