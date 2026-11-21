import HerpApp from "herp-app";
import { createTaskRegistry } from "./taskRegistry.js";
import { wireRoutes } from "./wireRoutes.js";

/**
 * @file Entry of the MCP app: builds the task registry, puts the MCP routes on their listeners and
 * starts the app.
 */

export interface IMcpAppConfiguration {
    /**
     * Expose the admin toolset on POST /mcp/admin. Off by default: a fresh
     * install serves user tasks only, and the operator opts in deliberately.
     */
    adminTools?: boolean;
}

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp<IMcpAppConfiguration>();

wireRoutes(app, createTaskRegistry(app.connector.content));

const start = async () => {
    try {
        await app.app.start();
        console.log("MCP app started");
    } catch (error) {
        console.error("Failed to start the MCP app:", error instanceof Error ? error.message : String(error));
    }
};
start();
