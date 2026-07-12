import HerpService from "herp-service";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import HerpApi from "./herpApi.js";
import WebdavResolver from "./resolver.js";
import LockManager from "./locks.js";
import FileLogger from "./logger.js";
import Notifier from "./notifier.js";
import { registerDavRoutes } from "./dav.js";
import type { IWebdavServiceConfig } from "./types.js";

const serviceInformation = {
    _hid: "Microservice.be3307c7faf48fa523cd10b1",
    name: "webdav",
    label: "WebDAV Access",
    description:
        "Serves herp content as a mountable WebDAV filesystem — folder trees are declared in the service configuration, files are Assets.",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    type: "microservice" as const,
    version: "0.0.1",
    endpoints: [],
};

// No permissions of its own: every request is signed with the END USER's
// api key, so the herp Provider layer enforces that user's permissions.
const installData = {
    permissions: [],
    configurations: [],
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);

const service = new HerpService<IWebdavServiceConfig>(serviceInformation, installData, {
    configurationPath: Path.join(
        __dirname,
        `../configuration/config${process.env.NODE_ENV ? "." + process.env.NODE_ENV : ""}.json`,
    ),
    cache: { enabled: false },
});

const fastify = service.service.fastify;

// The DAV verbs are not part of fastify's default method set.
fastify.addHttpMethod("PROPFIND", { hasBody: true });
fastify.addHttpMethod("PROPPATCH", { hasBody: true });
fastify.addHttpMethod("MKCOL", { hasBody: true });
fastify.addHttpMethod("LOCK", { hasBody: true });
fastify.addHttpMethod("COPY");
fastify.addHttpMethod("MOVE");
fastify.addHttpMethod("UNLOCK");

const connection = service.configuration.get().connection;
const serviceConfig = service.configuration.get().service as unknown as IWebdavServiceConfig;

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

// Registered through service.routes() so the DAV scope gets its own
// content-type parsers (raw streams) without touching /install & tasks.
service.routes((instance) => {
    registerDavRoutes(instance, { api, resolver, locks, log: logger, notifier, traceRequests: serviceConfig.traceRequests });
});

const start = async (): Promise<void> => {
    try {
        await service.service.start();
        logger.info(
            {
                api: `${connection.host}:${connection.port}`,
                mounts: (serviceConfig.mounts ?? []).map((mount) => mount.name),
                traceRequests: serviceConfig.traceRequests ?? false,
            },
            "herp-webdav-service started — mount http(s)://<host>:<port>/dav/",
        );
    } catch (err) {
        logger.error({ err }, "failed to start herp-webdav-service");
        process.exit(1);
    }
};

void start();
