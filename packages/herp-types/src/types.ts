

export interface ISocketEventsClient {
    sync: {checksum: string};
    test: {other: number};
}

export interface ISocketEventsServer {
    unauthenticated: {};
}

// Turns a listener map into functions
export type EventListenerMap<T> = {
    [Property in keyof T]: (props: T[Property], meta: ISocketEventMeta, callback: () => void) => void;
}

export interface ISocketEventMeta {
    checksum: string;
}

export type EventMessageLog<T> = {
    [K in keyof T]: {
        name: K;
        message: T[K];
        meta: ISocketEventMeta;
    }
}[keyof T];



export type  TestEventsClient = {
    counter: { payload: number };
    second: { mum: string };
};
export type  TestEventServer = {
    counter: { payload: number };
};

export * from './namespaceEvents';