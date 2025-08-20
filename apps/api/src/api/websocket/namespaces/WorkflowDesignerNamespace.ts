import NamespaceSocket from "../NamespaceSocket";
import { Socket} from "socket.io";
import NodeTypeService from "../../../system/workflows/nodes/nodeTypes/NodeTypeService";
import ReferenceValue from "../../../system/fields/fields/ReferenceValue";
import ContextResolver from "../../../resolvers/ContextResolver";
import { FormCollaborationEventsClient, FormCollaborationEventsServer, IContextData, IWorkflowDesignerState } from "herp-types";
import { IValues } from "../../../system/fields/BaseCollection";
import { ISchema } from "../../../system/schemas/ISchema";





/**
 * Class to send herp system events over the socket server under the /events namespace
 *
 * @export
 * @class EventNamespace
 * @extends {NamespaceSocket}
 */
export default class WorkflowDesignerNamespace extends NamespaceSocket<FormCollaborationEventsServer, FormCollaborationEventsClient> {

    private _openEditors: {[key: string]: Array<{
        state: IWorkflowDesignerState;
    }>} = {};

    constructor(ws) {
        super(ws, "/workflowDesigner");
    }

    /**
     * send an Event with a given payload
     *
     * @param {Events} event
     * @memberof EventNamespace
     */
    // public sendEvent(event: Events) {
    //     const payload = event["payload"] ? event["payload"] : Math.random();
    //     this._ws.emit(event.eventName, payload);
    // }

    protected _socket(socket: Socket): void {

        // Receives create events from socket connection
        socket.on("update", async (message) => {
            let state = message.state;

            // Set input and output schema for each  node where possible
            for (let node of state.nodes) {
                const NodeTypeClass = await NodeTypeService.getInstance().getNodeTypeClassByHid(node.data.nodeReference instanceof ReferenceValue ? node.data.nodeReference.toString() : node.data.nodeReference._hid.toString());
                if (!NodeTypeClass) {
                    continue;
                }
                const instance = new NodeTypeClass(undefined, undefined);
                let nodeConfiguration = node;
            
                try {
                    if (nodeConfiguration._hid && nodeConfiguration._hid.toString().startsWith("Tmp")) {
                        delete nodeConfiguration._hid;
                    }
                    instance.setConfiguration(nodeConfiguration);

                    // Set Input back via socket
                    node.data.inputSchema = await instance.getInputSchema();

                    // Set output via context
                    if (message.contextId) {
                        let outputSchema = await instance.getOutputSchema();
                        if (Object.keys(outputSchema).length >0) {
                            ContextResolver.getInstance().updateContext(
                                message.contextId,
                                {
                                    ["test"]: {
                                        values: {_hid: ""},
                                        schema: outputSchema,
                                    }
                                },
                                socket.User,
                            );
                        }
                    }

                } catch (e) {
                    // ignore invalid configurations because they need to be configured in the frontend.
                    // they have to be complete only on saving the workflow
                }
            }

             socket.emit("update", {
                 state,
             });
        });

        // Receives disconnect events from socket connection
        socket.on("disconnect", async () => {
            // if (this._socketContexts[socket.id]) {
            //     for (const id of this._socketContexts[socket.id]) {
            //         ContextResolver.getInstance().clearContext(id, socket.User);
            //     }
            // }
        });
    }
}