import { IValues} from "herp-types";
import { useFormDispatch, useFormOnChange } from "../../components/forms/formContext/FormContext";
import { FormFieldStates } from "../../components/forms/IForm";
import { IUser } from "herp-types/src/dataTypes";
import { useSyncedDocument } from "../useSyncDocument";
import { useEffect } from "react";

export interface IFormStateShared {
    [member: string]: {};
    meta: {        
        collaborationId?: string;
        formId: string;
    }
    renderedFields: FormFieldStates;
    collaborators: Array<{
        user: IUser;
    }>;
    initialValues: IValues;
}

export default function useFormCollaboration(
    params: {
        formId: string, 
        collaborationId: string, 
        initialContent?: IFormStateShared
    }
): [
    IFormStateShared, 
    {user: IUser}[],
] {
    const {collaborationId, initialContent} = params;
    const dispatchForm = useFormDispatch();
    
    const { document, updateDocument, presence } = useSyncedDocument<IFormStateShared>({
        namespace: "/formCollaboration/" + collaborationId, // optional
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
        updateDocument((doc)=> {
            doc.renderedFields = formState.renderedFields;
            doc.collaborators = formState.collaborators;
        });
    });

    useEffect(() => {
        dispatchForm({
            type: "SET_PRESENCE",
            users: presence,
        })
    }, [presence, dispatchForm]);
    
    return [document, presence];
}