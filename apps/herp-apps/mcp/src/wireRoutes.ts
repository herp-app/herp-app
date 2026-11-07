import type HerpApp from "herp-app";
import type { IMcpAppConfiguration } from "./index.js";
import { registerMcpRoutes } from "./mcpRoutes.js";
import type { ITaskRegistry } from "./taskRegistry.js";
import { registerUserMcpRoute } from "./userMcpRoute.js";

/**
 * @file Which route lives on which listener, apart from the app's start so a spec can hold it to
 * that: key headers on the public port only, the user token on the core-facing port only. A public
 * listener honouring the token would sign a stolen token for an outsider.
 */

/** Puts the MCP routes on their listeners; called before the app starts. */
export function wireRoutes(app: HerpApp<IMcpAppConfiguration>, tasks: ITaskRegistry): void {
    // Outside clients, on the public listener (the ingress port from the manifest, carrying
    // nothing of the SDK's surface), with their key headers. Never reads a user token.
    app.publicRoutes((instance) => {
        registerMcpRoutes(instance, app, tasks);
    });

    // herp's apps, through the core's proxy as /apps/mcp-herp-app/api/mcp, as the calling user.
    app.routes((instance) => {
        registerUserMcpRoute(instance, {
            userConnector: (source) => app.userConnector(source),
            loadTasks: () => tasks.loadEnabled(),
        });
    });
}
