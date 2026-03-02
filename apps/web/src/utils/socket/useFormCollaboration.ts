import type { IValues, FormFieldStates, ISyncDocumentPresent } from "herp-types";
import type { IUser } from "herp-types";
import { useFormDispatch, useFormOnChange } from "../../components/forms/formContext/FormContext";
import { useSharedDocument } from "../useSharedDocument";
import { useCallback, useEffect } from "react";
import useSocketConnection from "./useSocketConnection";


/**
 * Matches the backend IFormCollaborationData shape.
 */
export interface IFormCollaborationDocument {
    _hid?: string;
    renderedFields: FormFieldStates;
    collaborators: Array<{
        user: IUser;
        lastSeen?: Date;
    }>;
    initialContent?: IValues;
}


export default function useFormCollaboration(
    params: {
        formId: string,
        collaborationId: string,
        initialContent?: IFormCollaborationDocument
    }
): {
    document: IFormCollaborationDocument;
    presence: ISyncDocumentPresent[];
    setValues: (values: IValues) => void;
} {
    const {collaborationId, initialContent} = params;
    const dispatchForm = useFormDispatch();
    const [, emit] = useSocketConnection("/formCollaboration/" + collaborationId);

    const { document, updateDocument, presence } = useSharedDocument<IFormCollaborationDocument>({
        namespace: "/formCollaboration/" + collaborationId,
        defaultDocument: initialContent,
        presence: true,
    });

    useEffect(() => {
        if (document && document.renderedFields && document.collaborators) {
            dispatchForm({
                type: "SET_RENDERED_FIELDS",
                renderedFields: document.renderedFields,
                collaborators: document.collaborators,
            });
        }
    }, [document, dispatchForm]);

    useFormOnChange((formState) => {
        updateDocument((doc) => {
            doc.renderedFields = formState.renderedFields;
            doc.collaborators = formState.collaborators;
        });
    });

    useEffect(() => {
        dispatchForm({
            type: "SET_PRESENCE",
            users: presence,
        });
    }, [presence, dispatchForm]);

    const setValues = useCallback((values: IValues) => {
        emit("set-values", values);
    }, [emit]);

    return { document, presence, setValues };
}
