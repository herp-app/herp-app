import HerpApp from "herp-app";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import HerpApi from "./herpApi.js";
import WebdavResolver from "./resolver.js";
import LockManager from "./locks.js";
import FileLogger from "./logger.js";
import Notifier from "./notifier.js";
import { registerDavRoutes, type IDavDependencies } from "./dav.js";
import { applySettings, type IWebdavSettings } from "./settings.js";

/**
 * @file Entry of the WebDAV app. Identity and version are declared in manifest.yml. No permissions of
 * its own: every request is signed with the END USER's api key, so the herp Provider layer enforces
 * that user's permissions. The folder tree and the other options are app settings an admin edits in
 * herp; they are read when the app is ready and again each time they are saved, without a restart.
 * The app also serves the bundle of its settings widget (the folder editor) to the web app.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);

const app = new HerpApp({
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

const api = new HerpApi({
    host: connection.host,
    port: connection.port,
    routePrefix: connection.routePrefix ?? "/api",
});
// No folders until the settings are read (onReady below).
const resolver = new WebdavResolver(api, { mounts: [] });
const locks = new LockManager();
// Real logger — fastify runs with logger:false, so its .log is a no-op.
const logger = new FileLogger(Path.join(__dirname, "../logs"));
// Pushes failure reasons back to herp (bell + admin log), since DAV clients
// hide the response body.
const notifier = new Notifier(api, logger);
// One object for the life of the app: the settings switch its request trace on and off.
const deps: IDavDependencies = { api, resolver, locks, log: logger, notifier, traceRequests: false };

// Registered through app.publicRoutes() so the DAV scope gets its own
// content-type parsers (raw streams) without touching /install & tasks.
app.publicRoutes((instance) => {
    registerDavRoutes(instance, deps);
});

const readSettings = (): Promise<IWebdavSettings> => app.settings<IWebdavSettings>();
const targets = { resolver, notifier, deps, log: logger };
app.onReady(() => applySettings(readSettings, targets));
app.onSettingsChanged(() => applySettings(readSettings, targets));

const start = async (): Promise<void> => {
    try {
        // The bundle of the folder editor (build/ui/widgets/widgets.js), reached by the web app
        // through the core's app proxy as /apps/webdav/ui/widgets/widgets.js.
        await app.static({ root: "build/ui/widgets" });
        await app.app.start();
        logger.info({ api: `${connection.host}:${connection.port}` }, "herp-webdav-app started — mount http(s)://<host>:<port>/dav/");
    } catch (err) {
        logger.error({ err }, "failed to start herp-webdav-app");
        process.exit(1);
    }
};

void start();
