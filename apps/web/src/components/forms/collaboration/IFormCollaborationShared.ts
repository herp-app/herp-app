import { IValues } from "../../../app/IApp";
import { FieldPath } from "../../menus/IMenu";
import IUser from "../../user/IUser";

interface IFormEditor {
    user: IUser;
}

// SOCKET EVENTS

export interface IFormStateCollaborationAction {
    source: "local" | "server";
    type: string;
    fieldPath: FieldPath;
    userId?: string;
    collaborationId: string;
}

export interface IFormStateCollaborationActionValue extends IFormStateCollaborationAction {
    type: "SET_VALUE";
    value: unknown;
    silent?: boolean;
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

export type FormStateSocketActions = 
    IFormStateCollaborationActionValue | 
    IFormStateCollaborationActionAddMultiple | 
    IFormStateCollaborationActionFocus |
    IFormStateCollaborationActionBlock |
    IFormStateCollaborationActionRemoveMultiple;

export interface IFormStateServer {
    collaborationId: string;
    presence: Array<IFormEditor>;
    collaborators: Array<IFormEditor>;
    contextEvents: Array<FormStateSocketActions>;
 }


// This type is shared with the server
export type  CollaborationEventsClient = {
    join: {collaborationId: string, formId: string, initialContent?: IValues};
    leave: {collaborationId: string};
    context: FormStateSocketActions;
    close: {collaborationId: string};
};
  
// This type is shared with the server
export type  CollaborationEventsServer = {
    presence: {collaborationId: string; editors: Array<{ user: IUser}>};
    state: IFormStateServer;
    context: FormStateSocketActions;
    error: {collaborationId: string; type: string; message: string};
    close: {collaborationId: string};
};
