import type { IValues, FormFieldStates, ISyncDocumentPresent } from "herp-types";
import type { IUser } from "herp-types";
import { useFormActions, useFormOnChange } from "../../components/forms/formContext/FormContext";
import { useSharedDocument } from "../useSharedDocument";
import { useCallback, useEffect } from "react";
import useSocketConnection from "./useSocketConnection";
import { useSharedDocumentVersionPublisher } from "../sharedDocumentVersionContext";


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
    setValues: (values: Partial<IValues>) => void;
} {
    const {collaborationId, initialContent} = params;
    const formActions = useFormActions();
    const [, emit] = useSocketConnection("/formCollaboration/" + collaborationId);

    const { document, updateDocument, presence, getVersion } = useSharedDocument<IFormCollaborationDocument>({
        namespace: "/formCollaboration/" + collaborationId,
        defaultDocument: initialContent,
        presence: true,
    });

    // Publish the version getter so other parts of the form tree (e.g. LayoutEmbedded)
    // can attach a causality token to outgoing messages tied to this collaboration.
    useSharedDocumentVersionPublisher(getVersion);

    useEffect(() => {
        if (document && document.renderedFields && document.collaborators) {
            formActions.setRenderedFields(document.renderedFields, document.collaborators);
        }
    }, [document, formActions]);

    useFormOnChange((formState) => {
        updateDocument((doc) => {
            doc.renderedFields = formState.renderedFields;
            doc.collaborators = formState.collaborators;
        });
    });

    useEffect(() => {
        formActions.setPresence(presence);
    }, [presence, formActions]);

    const setValues = useCallback((values: Partial<IValues>) => {
        emit("set-values", values);
    }, [emit]);

    return { document, presence, setValues };
}
