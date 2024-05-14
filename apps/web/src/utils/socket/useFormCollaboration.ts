import { CollaborationEventsClient, CollaborationEventsServer, IValues} from "herp-types";
import { useSocketListener } from "./useSocketListener";
import { useSocketSend } from "./useSocketSend";
import { useEffect } from "react";
import { useFormDispatch } from "../../components/forms/formContext/FormContext";



export default function useFormCollaboration(params: {formId: string, collaborationId: string, initialContent?: IValues}) {
    const {formId, collaborationId, initialContent} = params;
    const dispatchForm = useFormDispatch();

    // State Sync
    useSocketListener<CollaborationEventsServer, "state">((updateEvent) => {
        if (!updateEvent) return;
        if (updateEvent.collaborationId !== collaborationId) return;

        // handle live users
        dispatchForm({
            type: "SET_PRESENCE",
            users: updateEvent.presence,
        });

        // save collaborators
        dispatchForm({
            type: "SET_COLLABORATORS",
            users: updateEvent.collaborators,
        });

        // Load stored events for the context
        if (updateEvent.contextEvents) {
            for (const event of updateEvent.contextEvents) {
                dispatchForm(event);
            }
        }
    }, "state", "/formCollaboration");

    // Handle context events form the server
    useSocketListener<CollaborationEventsServer, "event">((onContextEvents) => {
        if (onContextEvents?.collaborationId !== collaborationId) return;

        if (onContextEvents) {
            dispatchForm(onContextEvents);
        }
    }, "event", "/formCollaboration");

    const requestState = useSocketSend<CollaborationEventsClient, "state">("state", "/formCollaboration");

    // on mount request state
    useEffect(() => {
        console.log("Onmount request state")
        requestState({
            formId,
            collaborationId,
            initialContent,
        });
    }, []);


    // present


    // 
    
    
}