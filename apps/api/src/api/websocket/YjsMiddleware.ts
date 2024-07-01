import * as Y from 'yjs'
import { Namespace, Socket } from 'socket.io'
import * as AwarenessProtocol from 'y-protocols/awareness'
import { Observable } from 'lib0/observable'
import SharedService from '../../system/shared/SharedService'
import BaseCollectionShared from '../../system/shared/BaseCollectionShared'
import SchemaBase from '../../system/schemas/SchemaBase'
import SharedResolver from '../../resolvers/SharedResolver'
import User from '../../system/user/User'

/**
 * Level db persistence object
 */
export interface Persistence {
  bindState: (docName: string, ydoc: Document) => void
  writeState: (docName: string, ydoc: Document) => Promise<any>
  provider: any
}

/**
 * YSocketIO instance cofiguration. Here you can configure:
 * - gcEnabled: Enable/Disable garbage collection (default: gc=true)
 * - levelPersistenceDir: The directory path where the persistent Level database will be stored
 * - authenticate: The callback to authenticate the client connection
 */
export interface YSocketIOConfiguration {
    schema: SchemaBase;
    gcEnabled?: boolean
    authenticate?: (handshake: { [key: string]: any }) => Promise<boolean> | boolean
}

/**
 * YSocketIO class. This handles document synchronization.
 */
export class YjsMiddleware extends Observable<string> {
    private readonly configuration?: YSocketIOConfiguration;

    /**
     * YSocketIO constructor.
     * @constructor
     * @param {Namespace} io Server instance from Socket IO
     * @param {YSocketIOConfiguration} configuration (Optional) The YSocketIO configuration
     */
    constructor (configuration?: YSocketIOConfiguration) {
        super();

        this.configuration = configuration;
    }

    /**
     * YSocketIO initialization.
     *
     *  This method set ups a dynamic namespace manager for namespaces that match with the regular expression `/^\/yjs\|.*$/`
     *  and adds the connection authentication middleware to the dynamics namespaces.
     *
     *  It also starts socket connection listeners.
     * @type {() => void}
     */
    public async initialize (namespace: string, socket: Socket): Promise<void> {
        const doc = await this.initDocument(namespace, socket.nsp, socket.User, this.configuration?.gcEnabled)

        // @todo some doc are undefined. I don't know why - should checked later on
        if (doc === undefined) {
          return;
        }

        this.initSyncListeners(socket, doc);
        this.initAwarenessListeners(socket, doc);

        this.initSocketListeners(socket, doc);

        this.startSynchronization(socket, doc);
    }

  /**
   * This method creates a yjs document if it doesn't exist in the document map. If the document exists, get the map document.
   *
   *  - If document is created:
   *      - Binds the document to LevelDB if LevelDB persistence is enabled.
   *      - Adds the new document to the documents map.
   *      - Emit the `document-loaded` event
   * @private
   * @param {string} name The name for the document
   * @param {Namespace} namespace The namespace of the document
   * @param {boolean} gc Enable/Disable garbage collection (default: gc=true)
   * @returns {Promise<Document>} The document
   */
  private async initDocument (name: string, namespace: Namespace, user: User, gc: boolean = true): Promise<BaseCollectionShared> {
    if (!user) {
      return;
    }

    const doc = SharedResolver.getInstance().getDocument(name, this.configuration.schema, user);
    // const doc = SharedService.getInstance().getDocument(name, this.configuration.schema);

    doc.addListener("onUpdate", (doc, update) => {
        this.emit('document-update', [doc, update]);
        namespace.emit('sync-update', update);
    });
    doc.addListener("onChangeAwareness", (doc, update) => {
        this.emit('awareness-update', [doc, update]);
        namespace.emit('awareness-update', update);
    });
    doc.addListener("onDestroy", async (doc) => {
        this.emit('document-destroy', [doc]);
        namespace.disconnectSockets();
    });

    doc.gc = gc;


    this.emit('document-loaded', [doc]);
    
    return doc;
  }

  /**
   * This function initializes the socket event listeners to synchronize document changes.
   *
   *  The synchronization protocol is as follows:
   *  - A client emits the sync step one event (`sync-step-1`) which sends the document as a state vector
   *    and the sync step two callback as an acknowledgment according to the socket io acknowledgments.
   *  - When the server receives the `sync-step-1` event, it executes the `syncStep2` acknowledgment callback and sends
   *    the difference between the received state vector and the local document (this difference is called an update).
   *  - The second step of the sync is to apply the update sent in the `syncStep2` callback parameters from the server
   *    to the document on the client side.
   *  - There is another event (`sync-update`) that is emitted from the client, which sends an update for the document,
   *    and when the server receives this event, it applies the received update to the local document.
   *  - When an update is applied to a document, it will fire the document's "update" event, which
   *    sends the update to clients connected to the document's namespace.
   * @private
   * @type {(socket: Socket, doc: Document) => void}
   * @param {Socket} socket The socket connection
   * @param {Document} doc The document
   */
  private readonly initSyncListeners = (socket: Socket, doc: BaseCollectionShared): void => {
    socket.on('sync-step-1', (stateVector: Uint8Array, syncStep2: (update: Uint8Array) => void) => {
      syncStep2(Y.encodeStateAsUpdate(doc, new Uint8Array(stateVector)))
    })

    socket.on('sync-update', (update: Uint8Array) => {
      Y.applyUpdate(doc, update, null)
    })
  }

  /**
   * This function initializes socket event listeners to synchronize awareness changes.
   *
   *  The awareness protocol is as follows:
   *  - A client emits the `awareness-update` event by sending the awareness update.
   *  - The server receives that event and applies the received update to the local awareness.
   *  - When an update is applied to awareness, the awareness "update" event will fire, which
   *    sends the update to clients connected to the document namespace.
   * @private
   * @type {(socket: Socket, doc: Document) => void}
   * @param {Socket} socket The socket connection
   * @param {Document} doc The document
   */
  private readonly initAwarenessListeners = (socket: Socket, doc: BaseCollectionShared): void => {
    socket.on('awareness-update', (update: ArrayBuffer) => {
      AwarenessProtocol.applyAwarenessUpdate(doc.awareness, new Uint8Array(update), socket)
    })
  }

  /**
   *  This function initializes socket event listeners for general purposes.
   *
   *  When a client has been disconnected, check the clients connected to the document namespace,
   *  if no connection remains, emit the `all-document-connections-closed` event
   *  parameters and if LevelDB persistence is enabled, persist the document in LevelDB and destroys it.
   * @private
   * @type {(socket: Socket, doc: Document) => void}
   * @param {Socket} socket The socket connection
   * @param {Document} doc The document
   */
  private readonly initSocketListeners = (socket: Socket, doc: BaseCollectionShared): void => {
    socket.on('disconnect', async () => {
      if ((await socket.nsp.fetchSockets()).length === 0) {
        this.emit('all-document-connections-closed', [doc]);
        SharedResolver.getInstance().destroyDocument(socket.nsp.name.replace(/\/yjs\|/, ''));
      }
    });
  }

  /**
   * This function is called when a client connects and it emit the `sync-step-1` and `awareness-update`
   * events to the client to start the sync.
   * @private
   * @type {(socket: Socket, doc: Document) => void}
   * @param {Socket} socket The socket connection
   * @param {Document} doc The document
   */
  private readonly startSynchronization = (socket: Socket, doc: BaseCollectionShared): void => {
    try {
      socket.emit('sync-step-1', Y.encodeStateVector(doc), (update: Uint8Array) => {
        Y.applyUpdate(doc, new Uint8Array(update), this)
      });
      socket.emit('awareness-update', AwarenessProtocol.encodeAwarenessUpdate(doc.awareness, Array.from(doc.awareness.getStates().keys())))
    } catch (e) {
      console.log("E", e);
    }
  }
}
