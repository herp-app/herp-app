import type HerpApp from "herp-app";
import { registerKeyHeaderRoute } from "herp-mcp";
import { buildAdminServer } from "./adminServer.js";

/**
 * @file Which route lives on which listener, apart from the app's start so a spec can hold it to
 * that. The app has one endpoint, POST /mcp on the public listener, for callers with api key
 * headers. Nothing is put on the core-facing listener: a request through herp's app proxy is a
 * delegated one and never gets configuration rights.
 */

/** Puts the MCP endpoint on the public listener; called before the app starts. */
export function wireRoutes(app: HerpApp): void {
    // The public listener is the ingress port from the manifest. The route answers 401 without the
    // key headers. connector.config carries the env overrides a managed container gets, so it wins
    // over the stored connection.
    app.publicRoutes((instance) => {
        registerKeyHeaderRoute(
            instance,
            "/mcp",
            () => ({ ...app.configuration.get().connection, ...app.connector.config }),
            (connector) => buildAdminServer(connector),
        );
    });
}
