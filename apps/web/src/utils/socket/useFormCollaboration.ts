import { IValues} from "herp-types";
import { useFormDispatch, useFormOnChange } from "../../components/forms/formContext/FormContext";
import { FormFieldStates } from "../../components/forms/IForm";
import { IUser } from "herp-types/src/dataTypes";
import useStateBackendSync from "../useStateBackendSync";

interface IFormStateShared {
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

type FormCollaborationSyncActions = {
    type: "update";
    renderedFields: IFormStateShared["renderedFields"];
    collaborators: IFormStateShared["collaborators"];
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
    (action: FormCollaborationSyncActions) => void,
] {
    const {formId, collaborationId} = params;
    const dispatchForm = useFormDispatch();

    const [state, awareness, dispatch] = useStateBackendSync<IFormStateShared, FormCollaborationSyncActions>(
        `${formId}${collaborationId}`, 
        (state, action) => {
            switch(action.type) {
                case "update":
                    state.renderedFields = action.renderedFields;
                    state.collaborators = action.collaborators;
                    break;
            }
            return state;
        }, {
            onRemoteChange: ((state) => {
                console.log("Remote change", state);
                dispatchForm({
                    type: "SET_RENDERED_FIELDS",
                    renderedFields: state.renderedFields,
                    collaborators: state.collaborators,
                });
            }),
            onAwarenessChange: (state) => {
                dispatchForm({
                    type: "SET_PRESENCE",
                    users: state,
                });
            }
        }
    );

    useFormOnChange((formState) => {  
        console.log("Send changes to remote");
        dispatch({
            type: "update",
            renderedFields: formState.renderedFields,
            collaborators: formState.collaborators,
        });
    });
    
    return [state, awareness, dispatch];
}