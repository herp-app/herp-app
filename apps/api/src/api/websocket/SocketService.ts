import * as Configs from '../../serverconfig/index.js';
import type { DefaultEventsMap } from "socket.io";
import { Server } from "socket.io";
import * as http from 'http';
import type { Duplex } from 'stream';
import User from "../../system/user/User.js";
import DefaultNamespace from "./namespaces/DefaultNamespace.js";
import EventsNamespace from "./namespaces/EventsNamespace.js";
import FormCollaborationNamespace from "./namespaces/FormCollaborationNamespace.js";
import ContextsNamespace from "./namespaces/ContextNamespace.js";
import SystemLogMessagesNamespace from "./namespaces/SystemLogMessagesNamespace.js";
import NotificationsNamespace from "./namespaces/NotificationsNamespace.js";
import WorkflowJobsNamespace from "./namespaces/WorkflowJobsNamespace.js";
import AppInstallNamespace from "./namespaces/AppInstallNamespace.js";
import BulkOperationNamespace from "./namespaces/BulkOperationNamespace.js";

declare module 'socket.io' {
    interface Socket {
        User: User;
        checkDisconnect?: NodeJS.Timeout;
        checkValidity?: NodeJS.Timeout;
        token?: string;
        signature?: string;
        /** Until when the api-key signature counts as verified (see NamespaceSocket._validateApiKey). */
        apiKeyValidUntil?: number;
    }
}

/** A raw Node HTTP `upgrade` event handler, as stored on the server's listener list. */
type UpgradeListener = (req: http.IncomingMessage, socket: Duplex, head: Buffer) => void;

interface INamespaces {
    default: DefaultNamespace;
    events: EventsNamespace;
    // context: ContextsNamespace;
    formCollaboration: FormCollaborationNamespace;
    contexts: ContextsNamespace;
    systemLogMessages: SystemLogMessagesNamespace;
    notifications: NotificationsNamespace;
    workflowJobs: WorkflowJobsNamespace;
    appInstall: AppInstallNamespace;
    bulkOperation: BulkOperationNamespace;
}

/**
 * App to manage socket server and namespaces
 *
 * @class SocketService
 */
class SocketService {
    private static instance: SocketService;

    private _io: Server<DefaultEventsMap, DefaultEventsMap>; // Socket.io server instance

    private _namespaces: INamespaces;

    public static getInstance(): SocketService {
        if (!SocketService.instance) {
            SocketService.instance = new SocketService();
        }

        return SocketService.instance;
    }

    private constructor () {}

    /**
     * initiate the server and namespaces
     *
     * @param {http.Server} server
     * @memberof SocketService
     */
    public async init (server: http.Server ) {
        // The app UI proxy (@fastify/http-proxy with websocket:true, one registration per installed
        // app) installs a single global 'upgrade' listener that dispatches through the Fastify
        // router. That router has no /socket.io/ route, so it hijacks the core's own WebSocket
        // upgrade and corrupts it — the client receives a frame with the RSV1 bit set ("RSV1 must be
        // clear"), drops the socket, and (before this) fell back to the HTTP/2-broken polling
        // transport, surfacing as an endless "Server is not available" reconnect loop.
        //
        // Capture whatever upgrade listeners already exist (the app proxy's, and in dev the UI
        // proxy's) BEFORE engine.io attaches its own, then replace them all with one path-routing
        // dispatcher: /socket.io/ goes to engine.io, everything else to the pre-existing listeners so
        // app UIs (e.g. iframe embedded displays talking to their service) keep their WebSocket.
        // Reusing the real listeners keeps this independent of registration order and of either
        // library's internals.
        const otherUpgradeListeners = server.listeners("upgrade") as unknown as UpgradeListener[];

        this._io = new Server(server, {
            cors: {
                origin: Configs.getServerConfigs().cors,
            },
            transports: ["websocket", "polling"],
            connectionStateRecovery: {
                maxDisconnectionDuration: 2 * 60 * 1000,
            },
            maxHttpBufferSize: 1e8,
        });

        const enginePath = this._io.path();
        const engineUpgradeListeners = (server.listeners("upgrade") as unknown as UpgradeListener[])
            .filter(listener => !otherUpgradeListeners.includes(listener));
        server.removeAllListeners("upgrade");
        server.on("upgrade", (req, socket, head) => {
            if (req.url && req.url.startsWith(enginePath)) {
                for (const listener of engineUpgradeListeners) { listener.call(server, req, socket, head); }
            } else if (otherUpgradeListeners.length > 0) {
                for (const listener of otherUpgradeListeners) { listener.call(server, req, socket, head); }
            } else {
                socket.destroy();
            }
        });

        this._namespaces = {
            default: new DefaultNamespace(this._io),
            events: new EventsNamespace(this._io),
            // context: new ContextsNamespace(this._io),
            formCollaboration: new FormCollaborationNamespace(this._io),
            contexts: new ContextsNamespace(this._io),
            systemLogMessages: new SystemLogMessagesNamespace(this._io),
            notifications: new NotificationsNamespace(this._io),
            workflowJobs: new WorkflowJobsNamespace(this._io),
            appInstall: new AppInstallNamespace(this._io),
            bulkOperation: new BulkOperationNamespace(this._io),
        };
    }

    /**
     * get the instance of a particular namespace
     *
     * @template K
     * @param {K} name
     * @return {*}  {INamespaces[K]}
     * @memberof SocketService
     */
    public getNamespace<K extends keyof INamespaces>(name: K): INamespaces[K] {
        return this._namespaces[name];
    }
}

export default SocketService;