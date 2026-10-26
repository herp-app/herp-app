import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, act, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { useEffect, useMemo } from "react";
import type { IDataContextData, ISchema, IUser, IValues } from "herp-types";

const h = vi.hoisted(() => {
    type Listener = (...args: unknown[]) => void;
    type Sent = { event: string; args: unknown[] };

    /**
     * socket.io-client's socket as the hooks use it: an emit while disconnected waits in the send
     * buffer, which goes out before the "connect" listeners run; `active` from connect() on.
     */
    class FakeSocket {
        connected = false;
        active = false;
        readonly sent: Sent[] = [];
        private readonly _buffer: Sent[] = [];
        private readonly _listeners = new Map<string, Listener[]>();
        constructor(readonly nsp: string) {}
        connect() { this.active = true; return this; }
        disconnect() { this.active = false; this.connected = false; return this; }
        on(event: string, listener: Listener) {
            this._listeners.set(event, [...(this._listeners.get(event) ?? []), listener]);
            return this;
        }
        off(event: string, listener: Listener) {
            this._listeners.set(event, (this._listeners.get(event) ?? []).filter((l) => l !== listener));
            return this;
        }
        emit(event: string, ...args: unknown[]) {
            (this.connected ? this.sent : this._buffer).push({ event, args: structuredClone(args) });
            return this;
        }
        /** The server accepted the connect: the send buffer goes out, then "connect" fires. */
        serverConnect() {
            this.connected = true;
            this.active = true;
            this.sent.push(...this._buffer.splice(0));
            this.fire("connect");
        }
        /** The transport dropped (server restart): the socket stays active and reconnects. */
        serverDrop() {
            this.connected = false;
            this.fire("disconnect", "transport close");
        }
        /** A server event arrives. */
        fire(event: string, ...args: unknown[]) {
            for (const listener of [...(this._listeners.get(event) ?? [])]) listener(...args);
        }
    }

    const sockets = new Map<string, FakeSocket>();
    class FakeManager {
        engine = { readyState: "closed", close: () => undefined };
        socket(nsp: string) {
            let socket = sockets.get(nsp);
            if (!socket) {
                socket = new FakeSocket(nsp);
                sockets.set(nsp, socket);
            }
            return socket;
        }
    }
    return { FakeSocket, FakeManager, sockets };
});

vi.mock("socket.io-client", () => ({ Manager: h.FakeManager, Socket: h.FakeSocket }));
vi.mock("../../utils/tokenManager", () => ({
    getAccessToken: () => "token",
    getFreshAccessToken: async () => "token",
    onTokenRefreshListener: () => undefined,
}));

import { DataContextProvider, dataContextInstancesAtom, useDataContextSet } from "./DataContext";
import CurrentUserContextPublisher from "./CurrentUserContextPublisher";
import CurrentTenantContextPublisher from "./CurrentTenantContextPublisher";
import useDataContextResolver from "./useDataContextResolver";
import { userAtom } from "../../components/user/UserContext";
import { selectedTenantAtom } from "../AppContext";

/**
 * @file Regression spec of the start-up race on the root DataContext, driving the real
 * DataContextProvider, CurrentUserContextPublisher, useSharedDocument and useSocketConnection
 * against a fake socket: the session's user arrives between the socket's connect and the server's
 * `document-init`, whose document knows nothing of it. `currentUser` stays, a view filter keeps
 * resolving to the user, and `currentUser` never goes into a patch or a `document-default`.
 */

type FakeSocket = InstanceType<typeof h.FakeSocket>;
type ServerDocument = { _hid: string; owner: unknown; root: boolean; data: IDataContextData };

const USER_HID = "Content__system__users.6add8df531ab275702ae3b9f";
const TENANT_HID = "Content__system__tenants.6add8df6c23a17a953bb0996";
const USER: IUser = { _hid: USER_HID, username: "jo", realName: "Jo", email: "", language: "en", password: "", roles: [] };
const FALLBACK = "Could not resolve currentUser:/currentUser ";

/** A view's default filter on the current user, as the pill picker writes it. */
const VIEW_FILTER = { _hid: "", createdBy: { $eq: `{{context(currentUser:/currentUser;defaultValue:${FALLBACK})}}` } };

/** The root context's initial data, shaped like Initializer's. */
const initialRootContextData: IDataContextData = {
    action: { values: { _hid: "" }, schema: {} },
    contentId: { values: { _hid: "" }, schema: {} },
};

/** The keys the server adds to every context document it seeds. */
const SYSTEM_DATA: IDataContextData = {
    _indexes: { values: { _hid: "" }, schema: {} },
    _config: { values: { _hid: "" }, schema: {} },
    _date: { values: { _hid: "" }, schema: {} },
    _generate: { values: { _hid: "" }, schema: {} },
};

/** Resolves the view filter like a view does and shows the value it would send. */
function FilterProbe() {
    const input = useMemo(() => VIEW_FILTER as IValues, []);
    const { resolved } = useDataContextResolver(input);
    const value = (resolved as { createdBy?: { $eq?: unknown } } | undefined)?.createdBy?.$eq;
    return <span data-testid="filter">{String(value)}</span>;
}

/** Publishes `contextKey` (no contract: a key that does sync) once `hid` is given. */
function KeyPublisher({ contextKey, hid }: { contextKey: string; hid?: string }) {
    const [setContext] = useDataContextSet(contextKey);
    useEffect(() => {
        if (hid) setContext({ _hid: hid } as IValues, {} as ISchema);
    }, [hid, setContext]);
    return null;
}

function tree(options: { tenant?: boolean; probeHid?: string } = {}) {
    return (
        <DataContextProvider contextName="root" root initialData={initialRootContextData}>
            <CurrentUserContextPublisher />
            {options.tenant && <CurrentTenantContextPublisher />}
            <KeyPublisher contextKey="probe" hid={options.probeHid} />
            <FilterProbe />
        </DataContextProvider>
    );
}

function mount(options: { tenant?: boolean } = {}) {
    const store = createStore();
    if (options.tenant) store.set(selectedTenantAtom, TENANT_HID);
    const rendered = render(<Provider store={store}>{tree(options)}</Provider>);
    const socket = h.sockets.get("/context/root");
    if (!socket) throw new Error("the root context opened no socket");
    return {
        store,
        socket,
        unmount: rendered.unmount,
        rerender: (next: { probeHid?: string }) => rendered.rerender(<Provider store={store}>{tree({ ...options, ...next })}</Provider>),
    };
}

function rootData(store: ReturnType<typeof createStore>): IDataContextData {
    const root = Object.values(store.get(dataContextInstancesAtom)).find((instance) => instance.root);
    return root?.data ?? {};
}

function sent(socket: FakeSocket, event: string): unknown[][] {
    return socket.sent.filter((entry) => entry.event === event).map((entry) => entry.args);
}

/** What ContextNamespace makes of the client's `document-default`: the room's seed plus the
 *  system keys. The patches the client sent before the join never reached it. */
function serverDocument(socket: FakeSocket): ServerDocument {
    const seeds = sent(socket, "document-default");
    const seed = seeds[seeds.length - 1]?.[0] as ServerDocument | undefined;
    if (!seed) throw new Error("the client sent no document-default");
    return { ...seed, owner: USER, data: { ...SYSTEM_DATA, ...seed.data } };
}

const filterValue = () => screen.getByTestId("filter").textContent;

/** No patch and no room seed the client sent carries the user's context. */
function expectCurrentUserNeverSent(socket: FakeSocket) {
    for (const event of ["document-patch", "document-default"]) {
        for (const args of sent(socket, event)) {
            expect(JSON.stringify(args)).not.toContain("currentUser");
        }
    }
}

beforeEach(() => {
    h.sockets.clear();
});

describe("CurrentUserContextPublisher on the synced root DataContext", () => {
    it("keeps currentUser when the user arrives between connect and a document-init that lacks it", async () => {
        const { store, socket, unmount } = mount();

        await act(async () => { socket.serverConnect(); });
        await act(async () => { store.set(userAtom, USER); });
        expect(filterValue()).toBe(USER_HID);

        // The join answers with the room as seeded at the connect — without the user.
        await act(async () => { socket.fire("document-init", { version: 0, document: serverDocument(socket) }); });
        expect(rootData(store).currentUser?.values.currentUser).toBe(USER_HID);
        expect(filterValue()).toBe(USER_HID);

        // A forced resync answers with the same document.
        await act(async () => { socket.fire("sync-2", { version: 0, document: serverDocument(socket) }); });
        expect(filterValue()).toBe(USER_HID);

        // A reconnect re-seeds a fresh room from the client's view.
        await act(async () => { socket.serverDrop(); socket.serverConnect(); });
        await act(async () => { socket.fire("document-init", { version: 0, document: serverDocument(socket) }); });
        expect(filterValue()).toBe(USER_HID);

        expect(sent(socket, "document-default")).toHaveLength(2);
        expectCurrentUserNeverSent(socket);
        unmount();
    });

    it("keeps currentUser with a stored tenant: no early patch, and neither document-init nor sync-2 wipes it", async () => {
        const { store, socket, unmount } = mount({ tenant: true });

        await act(async () => { socket.serverConnect(); });
        await act(async () => { store.set(userAtom, USER); });

        await act(async () => { socket.fire("document-init", { version: 0, document: serverDocument(socket) }); });
        // What the server's version gate answers to a patch on a version it does not have.
        await act(async () => { socket.fire("sync-2", { version: 1, document: serverDocument(socket) }); });

        expect(rootData(store).currentUser?.values.currentUser).toBe(USER_HID);
        expect(rootData(store).currentTenant?.values.currentTenant).toBe(TENANT_HID);
        expect(filterValue()).toBe(USER_HID);
        // The client-owned initial keys are not in the room's seed, so start-up sends no patch
        // that the server would drop before its join.
        expect(sent(socket, "document-patch")).toEqual([]);
        expectCurrentUserNeverSent(socket);
        unmount();
    });

    it("keeps currentUser when the user arrives before the connect or after the document-init", async () => {
        const early = mount();
        await act(async () => { early.store.set(userAtom, USER); });
        await act(async () => { early.socket.serverConnect(); });
        await act(async () => { early.socket.fire("document-init", { version: 0, document: serverDocument(early.socket) }); });
        expect(filterValue()).toBe(USER_HID);
        expectCurrentUserNeverSent(early.socket);
        early.unmount();

        h.sockets.clear();
        const late = mount();
        await act(async () => { late.socket.serverConnect(); });
        await act(async () => { late.socket.fire("document-init", { version: 0, document: serverDocument(late.socket) }); });
        expect(filterValue()).toBe(FALLBACK);
        await act(async () => { late.store.set(userAtom, USER); });
        expect(filterValue()).toBe(USER_HID);
        expectCurrentUserNeverSent(late.socket);
        late.unmount();
    });

    it("still syncs a key without a client-owned contract", async () => {
        const { store, socket, rerender, unmount } = mount();
        await act(async () => { socket.serverConnect(); });
        await act(async () => { store.set(userAtom, USER); });
        await act(async () => { socket.fire("document-init", { version: 0, document: serverDocument(socket) }); });

        await act(async () => { rerender({ probeHid: "Probe.6add8df531ab275702ae3b9f" }); });

        const patches = sent(socket, "document-patch").map((args) => args[0] as { fromVersion: number; toVersion: number; operations: Array<{ op: string; path: string }> });
        expect(patches).toHaveLength(1);
        expect(patches[0].fromVersion).toBe(0);
        expect(patches[0].operations.map(({ op, path }) => `${op} ${path}`)).toEqual(["add /data/probe"]);
        expectCurrentUserNeverSent(socket);
        unmount();
    });
});
