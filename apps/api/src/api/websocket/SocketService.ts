import { Server } from "socket.io";
import * as http from 'http';
import { DefaultEventsMap } from "socket.io/dist/typed-events";
import User from "../../system/user/User";
import * as Configs from '../../serverconfig';
import DefaultNamespace from "./namespaces/DefaultNamespace";
// import TestNamespace from "./namespaces/TestNamespace";
import EventsNamespace from "./namespaces/EventsNamespace";
// import ContextsNamespace from "./namespaces/ContextNamespace";
// import FormCollaborationNamespace from "./namespaces/FormCollaborationNamespace";
import YjsNamespace from "./namespaces/YjsNamespace";
import TestNamespace from "./namespaces/TestNamespace";

declare module 'socket.io' {
    interface Socket {
      User: User;
      checkDisconnect?: NodeJS.Timeout;
      checkValidity?: NodeJS.Timeout;
      token: string;
    }
}

interface INamespaces {
    default: DefaultNamespace;
    events: EventsNamespace;
    // context: ContextsNamespace;
    // formCollaboration: FormCollaborationNamespace;
    test: TestNamespace;
    // yjs: YjsNamespace;
}

/**
 * Service to manage socket server and namespaces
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

        this._namespaces = {
            default: new DefaultNamespace(this._io),
            events: new EventsNamespace(this._io),
            // context: new ContextsNamespace(this._io),
            test: new TestNamespace(this._io),
            // formCollaboration: new FormCollaborationNamespace(this._io),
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