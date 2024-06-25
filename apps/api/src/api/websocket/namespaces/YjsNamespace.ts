import { Namespace } from "socket.io";
import { DefaultEventsMap } from "socket.io/dist/typed-events";
import { Document, YSocketIO } from 'y-socket.io/dist/server'
import NamespaceSocket from "../NamespaceSocket";
import { YjsMiddleware } from "../YjsMiddleware";
import Schema from "../../../system/schemas/Schema";
import HerpId from "../../../system/utils/idProvider/IdProvider";

export default class YjsNamespace extends NamespaceSocket<DefaultEventsMap, DefaultEventsMap> {

    private _y: YjsMiddleware;
    protected _ws: Namespace;

    constructor(ws) {
        super(ws, /^\/yjs\|.*$/);

        this._y = new YjsMiddleware({
            schema: new Schema("TestSchema").load({
                renderedFields: {
                    fieldType: "unknown",
                    name: "renderedFields",
                    label: "Rendered Fields",
                    _hid: new HerpId("Field__unknown"),
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    type: "field",
                },
                collaborators: {
                    fieldType: "unknown",
                    name: "collaboratorsFields",
                    label: "Collaborators",
                    _hid: new HerpId("Field__unknown"),
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    type: "field",
                },
            })
        });
    }

    // runs after a socket connection and after resolving user.
    protected _socket(socket) {

        this._y.initialize(socket.nsp.name.replace(/\/yjs\|/, ''), socket);
        
        

        // this._y.on('document-update', function(doc: Document, update: Uint8Array) {
        //     console.log("updated data ", doc.getMap("data").toJSON());
        // });

        // this._y.on('awareness-update', function(doc: Document, update: Uint8Array) {
        //     console.log("updated awarness", doc);
        // });

        this._y.on('document-loaded', function(doc: Document) {
            const data = doc.getMap("data");
            // console.log("Actual Data is: ", data);
3
            // data.observe((event, transaction) => {
            //     // console.log("Event", event);
            //     // console.log("Transaction origin", transaction);
            //     // console.log("Transaction origin", transaction.afterState);
            //     // console.log("Transaction origin", transaction.beforeState);

            //     // if (transaction.local) {
            //     //     return;
            //     // }
                
            //     // //@ts-ignore
            //     // data.set("count", count + 1, enhancementOrigin);
            //   });
        });

        this._y.on("all-document-connections-closed", function(doc: Document) {
            doc.awareness.destroy();
            doc.destroy();
        });

        // socket.on('disconnect', () => {
        //     console.log('Client disconnected', socket.id);
        // });
    }
}