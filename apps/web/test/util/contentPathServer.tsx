import type { InternalAxiosRequestConfig } from "axios";
import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IBundle, IEntity, IEventLog, IListResponse } from "herp-types";
import { useEffect } from "react";
import { act } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { quietStatusesOf } from "../../src/utils/quietStatuses";

/**
 * @file Test helpers for the specs of the content path producers (views, displays, forms, filters).
 * Configs carry an entity's bundle as a hid, content is addressed by the bundle name. The helpers
 * give the live case (the inquiry entity of the ordermanagement bundle), a query client that
 * answers by path and records every request, and a fake socket for content events.
 */

/** The bundle hid of ordermanagement, as the configs carry it. */
export const ORDERMANAGEMENT_HID = "Bundle.6179165c20b32aa362bfba11";

/** The answer of /bundles: it maps the hid to the name "ordermanagement". */
export const BUNDLE_LIST: IListResponse<IBundle> = {
    data: [
        { _hid: ORDERMANAGEMENT_HID, type: "bundle", name: "ordermanagement", label: "Order management" },
        { _hid: "Bundle.6179165c20b32aa362bfba12", type: "bundle", name: "crm", label: "CRM" },
    ],
    length: 2,
};

/** The inquiry entity as a view, form or display carries it: the bundle is a hid. */
export const INQUIRY_ENTITY: IEntity = {
    _hid: "Entity.6179165c20b32aa362bfba21",
    type: "entity",
    bundle: ORDERMANAGEMENT_HID,
    name: "inquiry",
    label: "Inquiry",
    fields: {},
} as unknown as IEntity;

/** The path an inquiry list or record is addressed by. */
export const INQUIRY_PATH = "/content/ordermanagement/inquiry";

/** An inquiry hid. The type part carries the bundle name. */
export const inquiryHid = (n: number): string => `Content__ordermanagement__inquiry.6179165c20b32aa362bfb${n.toString(16).padStart(3, "0")}`;

/** The answer of a path. A thrown error fails the query, a promise lets the test decide when it answers. */
export type PathAnswer = (path: string, context: QueryFunctionContext) => unknown;

export interface IPathServer {
    client: QueryClient;
    /** Every request, as its query key joined with "&", in the order they went out. */
    requests: string[];
}

/** react-query logs every failed query. The refusals here are on purpose. */
const silentLogger = { log: () => undefined, warn: () => undefined, error: () => undefined };

/** A query client whose query function answers by the first key element and records the request. */
export function servePaths(answer: PathAnswer): IPathServer {
    const requests: string[] = [];
    const queryFn = async (context: QueryFunctionContext): Promise<unknown> => {
        requests.push(context.queryKey.join("&"));
        const result = await answer(String(context.queryKey[0]), context);
        // react-query takes undefined as an error, so a path without an answer gives null.
        return result ?? null;
    };
    const client = new QueryClient({ logger: silentLogger, defaultOptions: { queries: { queryFn, retry: false } } });
    return { client, requests };
}

/** The requests that went to a content path, without the config reads. */
export const contentRequests = (requests: ReadonlyArray<string>): string[] => requests.filter((request) => request.startsWith("/content/"));

/**
 * An axios error as the adapter rejects it, with the given status. Like the app's query function,
 * the request carries the quiet statuses the query names in its meta.
 */
export function refused(status: number, context: QueryFunctionContext): AxiosError {
    const config: InternalAxiosRequestConfig & { quietStatuses?: number[] } = {
        headers: new AxiosHeaders(),
        quietStatuses: quietStatusesOf(context.meta),
    };
    return new AxiosError("Refused", AxiosError.ERR_BAD_REQUEST, config, undefined, {
        status, statusText: "Refused", data: { message: "Refused" }, headers: {}, config,
    });
}

/** A promise the test resolves by hand. */
export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve: (value: T) => void = () => undefined;
    const promise = new Promise<T>((settle) => { resolve = settle; });
    return { promise, resolve };
}

/** A listener of the fake socket. */
export type FakeSocketListener = { type: string; namespace?: string; callback: (message: IEventLog) => void };

/**
 * The module that replaces `src/utils/socket/useSocketListener` in a spec. Every listener lands in
 * `listeners` (a set from `vi.hoisted`), so `emitEvents` can reach it. The real useSystemEvents
 * still matches the source and the action.
 */
export function fakeSocketModule(listeners: Set<FakeSocketListener>) {
    return {
        useSocketListener: (callback: (message: IEventLog) => void, type: string, namespace?: string) => {
            useEffect(() => {
                const listener = { type, namespace, callback };
                listeners.add(listener);
                return () => { listeners.delete(listener); };
            });
        },
    };
}

/** Sends events to every "log" listener of the /events namespace. */
export function emitEvents(listeners: Set<FakeSocketListener>, ...events: IEventLog[]): void {
    act(() => {
        events.forEach((event) => listeners.forEach((listener) => {
            if (listener.type === "log" && listener.namespace === "/events") listener.callback(event);
        }));
    });
}

/** A content event as the api sends it: the source carries the bundle NAME. */
export function contentEvent(action: "create" | "update" | "delete", hid: string, bundle = "ordermanagement", entity = "inquiry"): IEventLog {
    return {
        source: ["content", bundle, entity, hid],
        action,
        name: `content:${action}`,
        payload: { content: hid },
    } as unknown as IEventLog;
}
