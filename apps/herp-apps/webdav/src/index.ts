import HerpApp from "herp-app";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import HerpApi from "./herpApi.js";
import WebdavResolver from "./resolver.js";
import LockManager from "./locks.js";
import FileLogger from "./logger.js";
import Notifier from "./notifier.js";
import { registerDavRoutes } from "./dav.js";
import type { IWebdavAppConfig } from "./types.js";

// Identity and version are declared in manifest.yml. No permissions of its own:
// every request is signed with the END USER's api key, so the herp Provider layer
// enforces that user's permissions.

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);

const app = new HerpApp<IWebdavAppConfig>({
    cache: { enabled: false },
});

// DAV is served to file managers, not to herp — so it lives on the app's public listener, the
// port the manifest declares as ingress. The core-facing one keeps /install and the tasks, and
// stays where only herp can reach it.
const fastify = app.app.publicFastify;

// The DAV verbs are not part of fastify's default method set.
fastify.addHttpMethod("PROPFIND", { hasBody: true });
fastify.addHttpMethod("PROPPATCH", { hasBody: true });
fastify.addHttpMethod("MKCOL", { hasBody: true });
fastify.addHttpMethod("LOCK", { hasBody: true });
fastify.addHttpMethod("COPY");
fastify.addHttpMethod("MOVE");
fastify.addHttpMethod("UNLOCK");

const connection = app.configuration.get().connection;
// Empty until the app is installed and configured: the core starts the container first and
// applies the configuration afterwards, so every field has to be optional at this point.
const serviceConfig = (app.configuration.get().app ?? {}) as unknown as IWebdavAppConfig;

const api = new HerpApi({
    host: connection.host,
    port: connection.port,
    routePrefix: connection.routePrefix ?? "/api",
});
const resolver = new WebdavResolver(api, serviceConfig);
const locks = new LockManager();
// Real logger — fastify runs with logger:false, so its .log is a no-op.
const logger = new FileLogger(Path.join(__dirname, "../logs"));
// Pushes failure reasons back to herp (bell + admin log), since DAV clients
// hide the response body.
const notifier = new Notifier(api, logger, serviceConfig.notifications ?? {});

// Registered through app.publicRoutes() so the DAV scope gets its own
// content-type parsers (raw streams) without touching /install & tasks.
app.publicRoutes((instance) => {
    registerDavRoutes(instance, { api, resolver, locks, log: logger, notifier, traceRequests: serviceConfig.traceRequests });
});

const start = async (): Promise<void> => {
    try {
        await app.app.start();
        logger.info(
            {
                api: `${connection.host}:${connection.port}`,
                mounts: (serviceConfig.mounts ?? []).map((mount) => mount.name),
                traceRequests: serviceConfig.traceRequests ?? false,
            },
            "herp-webdav-app started — mount http(s)://<host>:<port>/dav/",
        );
    } catch (err) {
        logger.error({ err }, "failed to start herp-webdav-app");
        process.exit(1);
    }
};

void start();
