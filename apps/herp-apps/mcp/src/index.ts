import HerpApp from "herp-app";
import { registerMcpRoutes } from "./mcpRoutes.js";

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

// The MCP endpoint serves outside clients, so it lives on the public listener —
// the ingress port from the manifest, carrying nothing of the SDK's surface.
app.publicRoutes((instance) => {
    registerMcpRoutes(instance, app);
});

const start = async () => {
    try {
        await app.app.start();
        console.log("MCP app started");
    } catch (error) {
        console.error("Failed to start the MCP app:", error);
    }
};
start();
