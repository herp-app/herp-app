import { IContextData } from "./IContext.js";
import { IValues } from "./general.js";
import { FormFieldStates } from "./IForm.js";
import { IUser } from "./IUser.js";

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
export type  ContextEventsClient<D = IContextData> = {
    create: {transferId: string};
    update: {contextId: string, data: D}
};
    
export type  ContextEventsServer<D = IContextData> = {
    created: {transferId: string, contextId: string}
    update: {contextId: string, data: D}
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

export interface IFormStateCollaborationActionPatchClient {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
}

export interface IFormStateCollaborationActionPatchServer {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
    integrityCheck: string;
}
