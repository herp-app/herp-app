import * as Y from 'yjs'
import * as AwarenessProtocol from 'y-protocols/awareness'
import BaseCollection from '../fields/BaseCollection'
import SchemaService from '../schemas/SchemaService'
import SchemaBase from '../schemas/SchemaBase'
import { ValidationMode } from '../schemas/ISchema'

/**
 * Clients added, updated and deleted to awareness.
 */
export interface AwarenessChange {
    /**
       * The clients added
       */
    added: number[]
    /**
       * The clients updated
       */
    updated: number[]
    /**
       * The clients removed
       */
    removed: number[]
}

/**
 * Document callbacks. Here you can set:
 * - onUpdate: Set a callback that will be triggered when the document is updated
 * - onChangeAwareness: Set a callback that will be triggered when the awareness is updated
 * - onDestroy: Set a callback that will be triggered when the document is destroyed
 */
export interface BaseCollectionSharedCallbacks {
    onUpdate: (doc: BaseCollectionShared, docUpdate: Uint8Array) => void
    onChangeAwareness: (doc: BaseCollectionShared, awarenessUpdate: Uint8Array) => void
    onDestroy: (doc: BaseCollectionShared) => Promise<void>
}



const gcEnabled = process.env.GC !== 'false' && process.env.GC !== '0'

export default class BaseCollectionShared<Schema extends SchemaBase = SchemaBase> extends Y.Doc {
    public name: string;
    public awareness: AwarenessProtocol.Awareness;
    private readonly _callbacks?: {
        [K in keyof BaseCollectionSharedCallbacks]: BaseCollectionSharedCallbacks[K][];
    } = {
        onUpdate: [],
        onChangeAwareness: [],
        onDestroy: [],
    };
    private _schema: Schema;

    

    /**
     * Document constructor.
     * @constructor
     * @param {string} name Name for the document
     * @param {Namespace} namespace The namespace connection
     * @param {BaseCollectionSharedCallbacks} callbacks The document callbacks
     */
    constructor (name: string, schema: Schema) {
        super({ gc: gcEnabled });
        this.name = name;
        this._schema = schema;
        this.awareness = new AwarenessProtocol.Awareness(this);
        this.awareness.setLocalState(null);

        this.awareness.on('update', this.onUpdateAwareness)

        this.on('update', this.onUpdateDoc);
    }

    public addListener<K extends keyof BaseCollectionSharedCallbacks>(name: K, callback: BaseCollectionSharedCallbacks[K]) {
        if (!this._callbacks[name].find(f => f === callback)) {
            this._callbacks[name].push(callback);
        }
    }

    public removeListener<K extends keyof BaseCollectionSharedCallbacks>(name: K, callback: BaseCollectionSharedCallbacks[K]) {
        const index = this._callbacks[name].findIndex(f => f === callback);
        if (index >= 0) {
            this._callbacks[name].splice(index);
        }
    }

    /**
     * Handles the document's update and emit the changes to clients.
     * @type {(update: Uint8Array) => void}
     * @param {Uint8Array} update
     * @private
     */
    private readonly onUpdateDoc = (update: Uint8Array): void => {
        // get current state
        const state = this.getMap("data").toJSON();

        // Apply the update to a temporary Yjs document
        const tempDoc = new Y.Doc();
        Y.applyUpdate(tempDoc, Y.encodeStateAsUpdate(this));  // Synchronize tempDoc with the original document
        Y.applyUpdate(tempDoc, update);  // Apply the new update to tempDoc
        const stateWithUpdate = tempDoc.getMap("data").toJSON();

        try {
            this._schema.build(stateWithUpdate, state, {validationMode: ValidationMode.update});
        } catch (e) {
            console.warn("Error here in state validation", e);
            return;
        }

        Y.applyUpdate(this, update);

        if ((this._callbacks?.onUpdate) != null) {
            try {
                for (const callback of this._callbacks["onUpdate"]) {
                    callback(this, update);
                }
            } catch (error) {
                console.warn(error);
            }
        }

        console.log("Updated State is", this.getMap("data").toJSON());

    }



    /**
     * Handles the awareness update and emit the changes to clients.
     * @type {({ added, updated, removed }: { added: number[], updated: number[], removed: number[] }) => void}
     * @param {AwarenessChange} awarenessChange
     * @private
     */
    private readonly onUpdateAwareness = ({ added, updated, removed }: AwarenessChange): void => {
        const changedClients = added.concat(updated, removed);
        const update = AwarenessProtocol.encodeAwarenessUpdate(this.awareness, changedClients);
        if ((this._callbacks?.onChangeAwareness) != null) {
            try {
                for (const callback of this._callbacks["onChangeAwareness"]) {
                    callback(this, update);
                }
            } catch (error) {
                console.warn(error);
            }
        }
    }

      /**
     * Destroy the document and remove the listeners.
     * @type {() => Promise<void>}
     */
    public async destroy (): Promise<void> {
        if ((this._callbacks?.onDestroy) != null) {
            try {
                for (const callback of this._callbacks["onDestroy"]) {
                    await callback(this);
                }
            } catch (error) {
                console.warn(error);
            }
        }
        this.awareness.off('update', this.onUpdateAwareness);
        this.off('update', this.onUpdateDoc);
        super.destroy();
    }


    public getData() {
        return this._schema.build(this.getMap("data").toJSON());
    }
}