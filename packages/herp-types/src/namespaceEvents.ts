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
