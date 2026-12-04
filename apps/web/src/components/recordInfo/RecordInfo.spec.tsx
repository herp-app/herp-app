import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IEventLog, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Spec of `useRecordInfo` with the app's live refresh: an update of the record reloads its
 * query exactly once (through `useLiveQueryRefresh`, which every app root mounts), and the info then
 * shows the new "updated" date. The hook has no listener of its own, so an update never loads twice.
 * `RecordInfo` reads the users quietly: a role that may not read users gets no 403 in the log bar.
 * Its dates show in the display zone, never in the zone of the process (run it also under
 * TZ=Europe/Berlin or TZ=Pacific/Auckland).
 */

// The fake socket: every "log" listener of the /events namespace gets the events the test emits.
const socket = vi.hoisted(() => new Set<{ type: string; namespace?: string; callback: (message: IEventLog) => void }>());

vi.mock("../../utils/socket/useSocketListener", async () => {
    const { useEffect } = await import("react");
    return {
        useSocketListener: (callback: (message: IEventLog) => void, type: string, namespace?: string) => {
            useEffect(() => {
                const listener = { type, namespace, callback };
                socket.add(listener);
                return () => { socket.delete(listener); };
            });
        },
    };
});

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { default: useLiveQueryRefresh } = await import("../../app/useLiveQueryRefresh");
const { default: RecordInfo, useRecordInfo } = await import("./RecordInfo");
const { displayTimeZoneAtom } = await import("../../utils/displayTimeZone");

const HID = "Content__shop__orders.65f000000000000000000031";
const PATH = `/content/shop/orders/${HID}`;
const USER_HID = "Content__system__users.65f000000000000000000032";

afterEach(() => cleanup());

function emitUpdate() {
    const event = { source: ["content", "shop", "orders", HID], action: "update", name: "content:update", payload: { content: HID } } as unknown as IEventLog;
    act(() => {
        socket.forEach((listener) => {
            if (listener.type === "log" && listener.namespace === "/events") listener.callback(event);
        });
    });
}

function Probe() {
    useLiveQueryRefresh();
    const info = useRecordInfo(HID);
    return <span data-testid="updated">{info?.updatedAt?.toISOString() ?? "-"}</span>;
}

describe("useRecordInfo", () => {
    it("loads the record once more on an update, through the live refresh only", async () => {
        const fetched: string[] = [];
        const queryFn = vi.fn(async ({ queryKey }: QueryFunctionContext): Promise<IValues> => {
            fetched.push(String(queryKey[0]));
            const minute = String(fetched.length).padStart(2, "0");
            return { _hid: HID, updatedAt: `2026-11-18T10:${minute}:00.000Z` } as unknown as IValues;
        });
        const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
        render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <DataContextProvider contextName="root"><Probe /></DataContextProvider>
                </Provider>
            </QueryClientProvider>,
        );
        await waitFor(() => expect(screen.getByTestId("updated").textContent).toBe("2026-11-18T10:01:00.000Z"));

        emitUpdate();
        await waitFor(() => expect(screen.getByTestId("updated").textContent).toBe("2026-11-18T10:02:00.000Z"));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

        expect(fetched.filter((path) => path === PATH)).toHaveLength(2);
    });

    it("reads the users of the lines quietly, so a 403 does not reach the log bar", async () => {
        const metas: Record<string, unknown> = {};
        const queryFn = vi.fn(async ({ queryKey, meta }: QueryFunctionContext): Promise<IValues> => {
            metas[String(queryKey[0])] = meta;
            return { _hid: USER_HID, realName: "Ada" } as unknown as IValues;
        });
        const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
        render(
            <QueryClientProvider client={client}>
                <Provider store={createStore()}>
                    <DataContextProvider contextName="root">
                        <RecordInfo info={{ updatedAt: new Date("2026-11-18T10:00:00.000Z"), updatedBy: USER_HID }} />
                    </DataContextProvider>
                </Provider>
            </QueryClientProvider>,
        );
        await waitFor(() => expect(metas[`/content/system/users/${USER_HID}`]).toBeDefined());
        // The context header stays; the quiet 403 is added to it.
        expect(metas[`/content/system/users/${USER_HID}`]).toMatchObject({ quietStatuses: [403] });
    });

    it("shows its dates in the display zone", () => {
        const store = createStore();
        store.set(displayTimeZoneAtom, "America/New_York");
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const { container } = render(
            <QueryClientProvider client={client}>
                <Provider store={store}>
                    <RecordInfo info={{ updatedAt: new Date("2026-03-28T23:30:00.000Z"), createdAt: new Date("2026-03-28T03:30:00.000Z") }} />
                </Provider>
            </QueryClientProvider>,
        );
        const lines = Array.from(container.querySelectorAll("p")).map((line) => line.textContent);
        expect(lines).toEqual(["Updated at 28.03.2026 19:30", "Created at 27.03.2026 23:30"]);

        act(() => { store.set(displayTimeZoneAtom, "Europe/Berlin"); });
        const berlin = Array.from(container.querySelectorAll("p")).map((line) => line.textContent);
        expect(berlin).toEqual(["Updated at 29.03.2026 00:30", "Created at 28.03.2026 04:30"]);
    });
});
