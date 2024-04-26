import { FieldPath } from "../schemas/ISchema";
import Form from "../forms/Form";
import { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { IFormStateCollaborationAction } from "herp-types/src/dataTypes";


export interface IFormStateCollaborationActionValue extends IFormStateCollaborationAction {
    type: "SET_VALUE";
    value: unknown;
}

export interface IFormStateCollaborationActionAddMultiple extends IFormStateCollaborationAction {
    type: "ADD_VALUE_TO_MULTIPLE";
    schemaPath: FieldPath;
    value?: unknown;
}

export interface IFormStateCollaborationActionRemoveMultiple extends IFormStateCollaborationAction {
    type: "REMOVE_VALUE_FROM_MULTIPLE";
    schemaPath: FieldPath;
    value?: unknown;
}

export interface IFormStateCollaborationActionFocus extends IFormStateCollaborationAction {
    type: "SET_FOCUS";
}

export interface IFormStateCollaborationActionBlock extends IFormStateCollaborationAction {
    type: "SET_BLOCK";
    selectedKey?: string;
}

export type FormStateCollaborationActions = IFormStateCollaborationActionValue | 
    IFormStateCollaborationActionRemoveMultiple |
    IFormStateCollaborationActionFocus |
    IFormStateCollaborationActionBlock |
    IFormStateCollaborationActionAddMultiple;


export interface IFormCollaborationState {
    form: Form;
    initialContent?: IValues;
    presence: Array<{ user: ReferenceValue<"User">; }>;
    collaborators: Array<{ user: ReferenceValue<"User">; }>;
    contextEvents: Array<FormStateCollaborationActions>;
 }
