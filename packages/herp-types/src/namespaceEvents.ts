import { IContextData } from "./dataTypes";
import { FieldPath, IValues } from "./general";
import { FormFieldStates, IFormEditor, IFormStateCollaborationAction } from "./IForm";
import { IUser } from "./IUser";

// GENERIC HELPER

export interface ISocketEventsClient {
    update_token: {token: string};
}

export interface ISocketEventsServer {
    unauthenticated: undefined;
}

// Turns a listener map into functions
export type EventListenerMap<T> = {
    [Property in keyof T]: (props: T[Property], callback: () => void) => void;
}


// SYSTEM EVENTS
export type  SystemEventsClient = {
    "nothing": boolean;
};

export type  SystemEventsServer = {
    "bundles:update": Date;
    "menus:update": Date;
    "entities:update": Date;
    "personas:update": Date;
    "content:update": {id: string, date: Date};
 };



// CONTEXT
export type  ContextEventsClient = {
    create: {transferId: string};
    update: {contextId: string, data: IContextData}
};
    
export type  ContextEventsServer = {
    created: {transferId: string, contextId: string}
    update: {contextId: string, data: IContextData}
};

// COLLABORATION

export interface IFormCollaborationState {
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

interface IFormStateCollaborationActionPatchClient {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
}

interface IFormStateCollaborationActionPatchServer {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
    integrityCheck: string;
}



// COLLABORATION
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

export type FormStateCollaborationActions = 
    IFormStateCollaborationActionValue | 
    IFormStateCollaborationActionAddMultiple | 
    IFormStateCollaborationActionFocus |
    IFormStateCollaborationActionBlock |
    IFormStateCollaborationActionRemoveMultiple;

export interface IFormStateServer {
    collaborationId: string;
    presence: Array<IFormEditor>;
    collaborators: Array<IFormEditor>;
    contextEvents: Array<FormStateCollaborationActions>;
 }

export type  CollaborationEventsClient = {
    presence: {user: IUser, collaborationId: string, formId: string};
    event: {collaborationId: string, formId: string, action: FormStateCollaborationActions};
    state: {collaborationId: string, formId: string, initialContent?: IValues};
    



    join: {collaborationId: string, formId: string, initialContent?: IValues};
    leave: {collaborationId: string};
    close: {collaborationId: string};
};

export type  CollaborationEventsServer = {
    state: IFormStateServer;
    presence: {collaborationId: string; editors: Array<IFormEditor>};
    event: FormStateCollaborationActions;

    
    error: {collaborationId: string; type: string; message: string};
    close: {collaborationId: string};
};