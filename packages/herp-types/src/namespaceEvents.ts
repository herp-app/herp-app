import type { IValues } from "./general.js";
import type { FormFieldStates } from "./IForm.js";
import type { IUser } from "./IUser.js";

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
