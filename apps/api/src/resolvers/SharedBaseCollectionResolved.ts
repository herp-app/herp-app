import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import SchemaBase from "../system/schemas/SchemaBase";
import BaseCollectionShared from "../system/shared/BaseCollectionShared";
import SharedService from "../system/shared/SharedService";
import User from "../system/user/User";
import * as Y from 'yjs'

interface IUserSharedDocument {
    user: User;
    doc: BaseCollectionShared;
}

export default class SharedBaseCollectionResolved {

    private _mainDocument: BaseCollectionShared;
    private _userDocuments: Map<string, IUserSharedDocument>;
    private _name: string;
    private _schema: SchemaBase;


    constructor(name: string, schema: SchemaBase) {
        this._mainDocument = SharedService.getInstance().getDocument(name, schema);
        this._userDocuments = new Map<string, IUserSharedDocument>();
        this._name = name;
        this._schema = schema;
    }


    getDocument(user: User): BaseCollectionShared {
        if (!user) {
            return;
        }

        if (!this._userDocuments.has(user._hid.toString())) {
            const userDoc = new BaseCollectionShared(this._name, this._schema);

            // clone data state
            const update = Y.encodeStateAsUpdate(this._mainDocument);
            Y.applyUpdate(userDoc, update);

            // Clone the awareness state
            const mainAwareness = this._mainDocument.awareness;
            const userAwareness = userDoc.awareness;
            const awarenessUpdate = encodeAwarenessUpdate(mainAwareness, Array.from(mainAwareness.getStates().keys()));
            applyAwarenessUpdate(userAwareness, awarenessUpdate, undefined);

            this._addSyncListener(user._hid.toString(), userDoc);
            this._addSyncListenerAwareness(user._hid.toString(), userDoc.awareness);
            this._addDestroyListener(user._hid.toString(), userDoc);

            this._userDocuments.set(user._hid.toString(), {user, doc: userDoc});
        }



        return this._userDocuments.get(user._hid.toString()).doc;
    }

    public destroy() {
        this._userDocuments.forEach(userDoc => {
            userDoc.doc.awareness.destroy();
            userDoc.doc.destroy();
        });
        this._mainDocument.destroy();
    }

    private _addDestroyListener(userId: string, userDoc: BaseCollectionShared) {
        userDoc.addListener("onDestroy", async () => {
            this._userDocuments.delete(userId);
        });
    }

    private _addSyncListener(userId: string, userDoc: BaseCollectionShared) {
        userDoc.on('update', (update, origin, doc) => {
            Y.applyUpdate(this._mainDocument, update);
            this._userDocuments.forEach((doc, id) => {
              if (id !== userId) {
                Y.applyUpdate(doc.doc, update);
              }
            });
        });
    }


    private _addSyncListenerAwareness(userId: string, userAwareness: Awareness) {
        userAwareness.on('update', ({ added, updated, removed }, origin) => {
            const changedClients = added.concat(updated).concat(removed);
            const encodedAwarenessUpdate = encodeAwarenessUpdate(userAwareness, changedClients);

            // Apply the encoded awareness update to all other documents
            applyAwarenessUpdate(this._mainDocument.awareness, encodedAwarenessUpdate, undefined);
            this._userDocuments.forEach((doc, id) => {
                if (id !== userId) {
                    applyAwarenessUpdate(doc.doc.awareness, encodedAwarenessUpdate, origin);
                }
            });
        });
    }

}