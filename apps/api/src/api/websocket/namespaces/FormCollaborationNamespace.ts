import NamespaceSocket from "../NamespaceSocket";
import { Server, Socket } from "socket.io";

import { FormStateCollaborationActions } from "../../../system/formsCollaboration/IFormsCollaborations";
import FormCollaborationResolver from "../../../resolvers/FormCollaborationResolver";
import FormCollaborationService from "../../../system/formsCollaboration/FormCollaborationService";
import { CollaborationEventsClient, CollaborationEventsServer, EventListenerMap } from "herp-types";
import { IFormEditor } from "herp-types/src/dataTypes";


/**
 * Class to send herp system events over the socket server under the /events namespace
 *
 * @export
 * @class EventNamespace
 * @extends {NamespaceSocket}
 */
export default class FormCollaborationNamespace extends NamespaceSocket<CollaborationEventsClient, CollaborationEventsServer> {

    constructor(ws) {
        super(ws, "/formCollaboration");

        // Listen to Collab onClose event and send event to other participants
        FormCollaborationService.getInstance().onClose((collaborationId) => {
            // -- this._ws.to(collaborationId).emit("close", {collaborationId});
            this._ws.socketsLeave(collaborationId);
        });

        // Listen to onEvent and send events to other participants
        FormCollaborationService.getInstance().onEvent(async (message) => {
            // send changes to all other participants
            for (const clients of this._ws.sockets) {
                const [, socketClient] = clients;
                if (socketClient.in(message.collaborationId)) {
                    if (message.userId && socketClient.User._hid.toString() === message.userId && !message?.meta?.setValue) {
                        continue;
                    }

                    try {
                        const allowed = await FormCollaborationResolver.getInstance().receiveEvent(message, socketClient.User);
                        if (allowed) {
                            await this.emit("context", allowed, socketClient);
                        }
                    } catch (e) {
                        
                    }
                }
            }
        });
    }

    /**
     * send an Event with a given payload
     *
     * @param {Events} event
     * @memberof EventNamespace
     */
    public sendEvent(event) {
        const payload = event["payload"] ? event["payload"] : Math.random();
        this.emit(event.eventName, payload);
    }



    protected _socket(socket: Socket<EventListenerMap<CollaborationEventsClient>, EventListenerMap<CollaborationEventsServer>>) {

        // Join a form
        socket.on("join", async (message) => {
            const {collaborationId, formId, initialContent} = message;
            
            try {
                const collaboration = await FormCollaborationResolver.getInstance().join(collaborationId, {
                    formId,
                    user: socket.User,
                    initialContent,
                });

                // join the socket room of the collaborationId
                socket.join(message.collaborationId);
                
                // tell other participants that a new one is in the form
                const presence = await collaboration.getPresence() as IFormEditor[];
                const collaborators = await collaboration.getCollaborators() as IFormEditor[];
                this._ws.to(collaborationId).emit("presence", {collaborationId, editors: presence}, {checksum: ""}, () => {});
    
                // send already created data as initial data to the joined socket.
                const state = await FormCollaborationResolver.getInstance().getFormCollaboration(collaborationId, socket.User);
                this.emit("state", {
                    collaborationId,
                    contextEvents: state.contextEvents,
                    presence,
                    collaborators,
                }, socket);
            } catch (e) {
                socket.emit("error", {collaborationId, type: "error", message: e.message}, {checksum: ""}, () => {});
            }

        });

        // leave a room
        socket.on("leave", async (message) => {
            try {
                const collaboration = await FormCollaborationResolver.getInstance().leave(message.collaborationId, {
                    user: socket.User,
                });
                if (collaboration) {
                    // tell other participants that a new one is in the form
                    if (collaboration.presence.length > 0) {
                        const presence = await collaboration.getPresence()as IFormEditor[];
                        socket.to(message.collaborationId).emit("presence", {collaborationId: message.collaborationId, editors: presence}, {checksum: ""}, () => {});
                    }
                }
            } catch (e) {
                console.log("e", e);
                this.emit("error", {collaborationId: message.collaborationId, type: "error", message: e.message}, socket);
            }

            // leave the socket room of the formId
            socket.leave(message.collaborationId);
        });


        // close a collaboration
        socket.on("close", async (message) => {
            await FormCollaborationResolver.getInstance().close(message.collaborationId, {user: socket.User}); 
            
            socket.to(message.collaborationId).emit("close", {collaborationId: message.collaborationId}, {checksum: ""}, () => {});

            // Leave all participants the room
            this._ws.socketsLeave(message.collaborationId);
        });

        
        socket.on("context", async (messageFromClient) => {
            try {
                const message: FormStateCollaborationActions = {
                    ...messageFromClient,
                    source: "server",
                };

                await FormCollaborationResolver.getInstance().addEvent(message, socket.User);
            } catch (e) {
                this.emit("error", {collaborationId: messageFromClient.collaborationId, type: "error", message: e.message}, socket);
            }
        });

        // Client stops connection => cleanup collaborations
        socket.on("disconnecting", async () => {
            const rooms = socket.rooms;
            for (const room of rooms) {
                try {
                    const collaboration = await FormCollaborationResolver.getInstance().getFormCollaboration(room, socket.User);
                    if (collaboration && collaboration.presence.length === 1 && collaboration.presence[0].user.toString() === socket.User._hid.toString()) {
                        await FormCollaborationResolver.getInstance().close(room, {user: socket.User});
                        continue;
                    }
                } catch (e) {
                    
                }

                // The user just leaves the collaboration
                try {
                    const leaveCollaboration = await FormCollaborationResolver.getInstance().leave(room, {
                        user: socket.User,
                    });
                    if (leaveCollaboration) {
                        // tell other participants that a new one is in the form
                        if (leaveCollaboration.presence.length > 0) {
                            const presence = await leaveCollaboration.getPresence()as IFormEditor[];
                            socket.to(room).emit("presence", {collaborationId: room, editors: presence}, {checksum: ""}, () => {});
                        }
                    }
                } catch (e) {
                    console.log("e", e);
                    this.emit("error", {collaborationId: room, type: "error", message: e.message}, socket);
                }
            }
        });
    }
}