import NamespaceSocket from "../NamespaceSocket";

type  TestEventsClient = {
    counter: { payload: number };
    second: { mum: string };
};
type  TestEventServer = {
    counter: { payload: number };
 };

/**
 * Class to send herp system Tests over the socket server under the /tests namespace
 *
 * @export
 * @class TestNamespace
 * @extends {NamespaceSocket}
 */
export default class TestNamespace extends NamespaceSocket<TestEventServer, TestEventsClient> {

    private _counts: number = 0;

    constructor(ws) {
        super(ws, "/tests");
    }

    protected _socket(socket) {

        socket.on("counter", (message) => {
            this._counts = message.payload;
            console.log("Counts ok", this._counts);
            this.emit("counter", {payload: this._counts});
        })
    }
}