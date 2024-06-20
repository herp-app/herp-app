import Schema from "../system/schemas/Schema";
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
            const update = Y.encodeStateAsUpdate(this._mainDocument);

            Y.applyUpdate(userDoc, update);
            this._userDocuments.set(user._hid.toString(), {user, doc: userDoc});

            this._addSyncListener(user._hid.toString(), userDoc);

            userDoc.awareness = this._mainDocument.awareness;
            return userDoc;
        }



        return this._userDocuments.get(user._hid.toString()).doc;
    }


    private _addSyncListener(userId, userDoc) {
        userDoc.on('update', (update, origin, doc) => {
            this._userDocuments.forEach((doc, id) => {
              if (id !== userId) {
                Y.applyUpdate(doc.doc, update);
              }
            });
         
        });
    }

    public destroyDocument(user: User) {
        this._userDocuments.get(user._hid.toString()).doc.destroy();
        this._userDocuments.delete(user._hid.toString());
    }


}