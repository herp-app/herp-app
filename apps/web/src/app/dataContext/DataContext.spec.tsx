import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import { Provider, createStore } from "jotai";

const h = vi.hoisted(() => {
    class FakeSocket {
        connected = false;
        active = false;
        constructor(public nsp: string) {}
        connect() {
            this.active = true;
            connects.push(this.nsp);
            return this;
        }
        disconnect() {
            this.active = false;
            return this;
        }
        emit() { return this; }
        on() { return this; }
        off() { return this; }
    }
    const connects: string[] = [];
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
    return { FakeSocket, FakeManager, connects };
});

vi.mock("socket.io-client", () => ({ Manager: h.FakeManager, Socket: h.FakeSocket }));
vi.mock("../../utils/tokenManager", () => ({
    getAccessToken: () => "token",
    getFreshAccessToken: async () => "token",
    onTokenRefreshListener: () => undefined,
}));

import { DataContextProvider } from "./DataContext";

/**
 * @file Unit tests of DataContextProvider: a non-synced provider opens no socket, a root provider
 * syncs over its own context namespace only.
 */

function renderProvider(element: React.ReactNode) {
    return render(<Provider store={createStore()}>{element}</Provider>);
}

beforeEach(() => {
    h.connects.length = 0;
});

describe("DataContextProvider", () => {
    it("opens no socket for a non-synced provider", () => {
        const { unmount } = renderProvider(
            <DataContextProvider contextName="local" parent>
                <span>child</span>
            </DataContextProvider>
        );
        unmount();

        expect(h.connects).toEqual([]);
    });

    it("syncs a root provider over its own context namespace only", () => {
        const { unmount } = renderProvider(
            <DataContextProvider contextName="rootCtx" root>
                <DataContextProvider contextName="nested" parent>
                    <span>child</span>
                </DataContextProvider>
            </DataContextProvider>
        );
        unmount();

        expect(h.connects).toEqual(["/context/rootCtx"]);
    });
});
