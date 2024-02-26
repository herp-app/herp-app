import {Chip, Grow } from "@mui/material";
import React, { useEffect } from "react";
import { HerpId, IValues } from "../../../app/IApp";
import { useWebSocket } from "../../../utils/useWebSocket";
import { useNotificationDispatch } from "../../notifications/NotificationContext";
import UserAvatar from "../../user/UserAvatar";
import { useFormDispatch, useFormState } from "../formContext/FormContext";
import { CollaborationEventsServer } from "./IFormCollaborationShared";



type Props = {
    collaborationId: string;
    formId: HerpId;
    initialContent?: IValues;
}

export default function FormCollaborationEditors (props: Props) {
    const { collaborationId, formId, initialContent } = props;
    const join = useWebSocket(() => {}, "join", "/formCollaboration");
    const leave = useWebSocket(() => {}, "leave", "/formCollaboration");
    const dispatchForm = useFormDispatch();
    const {presence} = useFormState();
    const notify = useNotificationDispatch();

    useEffect(() => {
        join({
            collaborationId: collaborationId,
            formId: formId.toString(),
            initialContent,
        });

        return () => {
            leave({collaborationId});
        }
    }, [collaborationId, join, leave, initialContent, formId]);

    useWebSocket<CollaborationEventsServer["state"]>((stateEvents) => {
        if (!stateEvents) return;
        if (stateEvents.collaborationId !== collaborationId) return;

        // handle live users
        dispatchForm({
            type: "SET_PRESENCE",
            users: stateEvents.presence,
        });

        // save collaborators
        dispatchForm({
            type: "SET_COLLABORATORS",
            users: stateEvents.collaborators,
        });

        // Load stored events for the context
        if (stateEvents.contextEvents) {
            for (const event of stateEvents.contextEvents) {
                dispatchForm(event);
            }
        }
    }, "state", "/formCollaboration");

    // Proxy socket updates to form context
    useWebSocket<CollaborationEventsServer["presence"]>((presentUsers) => {
        if (presentUsers?.collaborationId !== collaborationId) return;

        dispatchForm({
            type: "SET_PRESENCE",
            users: presentUsers?.editors ? presentUsers.editors : [],
        });
    }, "presence", "/formCollaboration");

    // Handle context events form the server
    useWebSocket<CollaborationEventsServer["context"]>((onContextEvents) => {
        if (onContextEvents?.collaborationId !== collaborationId) return;

        if (onContextEvents) {
            dispatchForm(onContextEvents);
        }
    }, "context", "/formCollaboration");

    // Handle error events
    useWebSocket<CollaborationEventsServer["error"]>((errorEvents) => {
        if (errorEvents) {
            if (errorEvents.message && errorEvents.message.startsWith("There is no ongoing collaboration with the id")) {
                join({
                    collaborationId: collaborationId,
                    formId: formId.toString(),
                    initialContent,
                });
                return;
            }
            notify({
                type: "NEW", 
                notification: { 
                    title: "Form Collaboration", 
                    message: errorEvents.message, 
                    severity: "error", 
                    removeAfter: "clicked"
                }
            });
        }
    }, "error", "/formCollaboration");
    
    useWebSocket<CollaborationEventsServer["close"]>((closeEvents) => {
        if (closeEvents && closeEvents.collaborationId === collaborationId) {
            dispatchForm({
                type: "CLEAR_COLLABORATION",
            });
        }
    }, "close", "/formCollaboration");


    if (!presence) {
        return null;
    }

    return <div>
        {presence.map(({user}) => <React.Fragment key={user.email}>
            <Grow in={true}>
                <Chip avatar={<UserAvatar user={user} />} label={user.realName} />
            </Grow>
        </React.Fragment>)}
    </div>
}