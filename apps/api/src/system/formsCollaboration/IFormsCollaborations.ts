import Form from "../forms/Form";
import { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { FormStateCollaborationActions } from "herp-types";



export interface IFormCollaborationState {
    form: Form;
    initialContent?: IValues;
    presence: Array<{ user: ReferenceValue<"User">; }>;
    collaborators: Array<{ user: ReferenceValue<"User">; }>;
    contextEvents: Array<FormStateCollaborationActions>;
 }
