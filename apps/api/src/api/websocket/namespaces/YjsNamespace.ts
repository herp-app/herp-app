import { Namespace } from "socket.io";
import { DefaultEventsMap } from "socket.io/dist/typed-events";
import { Document, YSocketIO } from 'y-socket.io/dist/server'
import NamespaceSocket from "../NamespaceSocket";

export default class YjsNamespace extends NamespaceSocket<DefaultEventsMap, DefaultEventsMap> {

    private _y: YSocketIO;
    protected _ws: Namespace;

    constructor(ws) {
        
        const y = new YSocketIO(ws, {
            
        });
        y.initialize();
        
        super(ws, /^\/yjs\|.*$/);

        this._y = y;
        this._ws = this._y.nsp;

        this._y.on('document-update', function(doc: Document, update: Uint8Array) {
            // console.log("updated data ", doc.getMap("data").toJSON());
        });

        this._y.on('document-loaded', function(doc: Document) {
            const data = doc.getMap("data");
            console.log("Actual Data is: ", data);

            data.observe((event, transaction) => {
                // console.log("Event", event);
                // console.log("Transaction origin", transaction);
                // console.log("Transaction origin", transaction.afterState);
                // console.log("Transaction origin", transaction.beforeState);

                // if (transaction.local) {
                //     return;
                // }
                
                // //@ts-ignore
                // data.set("count", count + 1, enhancementOrigin);
              });
        });

        this._y.on("all-document-connections-closed", function(doc: Document) {
            doc.awareness.destroy();
            doc.destroy();
            console.log("Destroy document cc");
        });
    }


    protected _socket(socket) {

        console.log("Apply socket listeners");


        socket.on('disconnect', () => {
            console.log('Client disconnected', socket.id);
        });
    }
}