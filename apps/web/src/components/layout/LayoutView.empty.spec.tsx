import type { IElementViewVariant, IView } from "herp-types";
import type { FakeSocketListener } from "../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { BUNDLE_LIST, INQUIRY_ENTITY, ORDERMANAGEMENT_HID, contentRequests, deferred, inquiryHid, servePaths } from "../../../test/util/contentPathServer";

/**
 * @file Tests when a view placed in a layout reports itself empty to the layout. A view that loaded
 * without entries reports empty after a short moment, not while its first load runs. A view with
 * entries does not, and neither does a view the viewer narrowed with a filter. The filter of the placement does not count as narrowed.
 * A view type that loads its records itself (planner, calendar) keeps them out of the view data, so
 * it never reports empty. No real view type has `ownLoading` yet, a mocked registry entry stands in.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
// The name of the view that the mocked registry gives `ownLoading`.
const stub = vi.hoisted(() => ({ ownLoadingName: "plan" }));

vi.mock("../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
// Which view type renders the rows does not matter here.
vi.mock("../views/View", () => ({ default: () => <div data-testid="view" /> }));
vi.mock("../views/viewTypeBehaviors", async (importOriginal) => {
    const original = await importOriginal<typeof import("../views/viewTypeBehaviors")>();
    return {
        ...original,
        viewTypeBehaviorOf: (configuration: IView) => configuration.name === stub.ownLoadingName
            ? { ...original.viewTypeBehaviorOf(configuration), ownLoading: true }
            : original.viewTypeBehaviorOf(configuration),
    };
});

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../systemLogMessages/SystemLogMessagesContext");
const { LayoutEmptyContent } = await import("./LayoutEmptyContent");
const { default: LayoutView } = await import("./LayoutView");

const LIST_HID = "View.6179165c20b32aa362bfba41";
const PLAN_HID = "View.6179165c20b32aa362bfba42";

function viewOf(hid: string, name: string): IView {
    return {
        _hid: hid,
        type: "view",
        bundle: ORDERMANAGEMENT_HID,
        name,
        label: "Inquiries",
        entity: INQUIRY_ENTITY,
        viewType: { table: { _hid: "", columns: [] } },
    } as unknown as IView;
}

const LIST = viewOf(LIST_HID, "inquiries");
const PLAN = viewOf(PLAN_HID, stub.ownLoadingName);

/** The answer of a list with this many rows. */
const listOf = (rowCount: number) => ({ data: Array.from({ length: rowCount }, (_, index) => ({ _hid: inquiryHid(index + 1) })), length: rowCount });

/** Renders the element inside a layout placement that records every empty report. `answer` lets
 *  the test decide when the list answers. */
function renderElement(view: IView, rowCount: number, variant: Partial<IElementViewVariant> = {}, answer?: Promise<unknown>) {
    const reports: boolean[] = [];
    const onReport = (_placementKey: string, empty: boolean) => { reports.push(empty); };
    const server = servePaths((path) => {
        if (path === `/views/${view._hid}`) return view;
        if (path === "/bundles") return BUNDLE_LIST;
        if (path.startsWith("/content/")) return answer ?? listOf(rowCount);
        return undefined;
    });
    render(
        <QueryClientProvider client={server.client}>
            <Provider store={createStore()}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">
                        <LayoutEmptyContent placementKey="list" hiding={true} empty={false} onReport={onReport}>
                            <LayoutView view={{ viewReference: view._hid, ...variant } as unknown as IElementViewVariant} />
                        </LayoutEmptyContent>
                    </DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>,
    );
    return { requests: server.requests, reports };
}

const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

/** Lets the last answer render first, then waits longer than a view must stay empty. React renders
 *  an update inside act only when act ends, but the timer of the reporter runs inside it. */
async function longerThanTheSettleTime() {
    await settle(50);
    await settle(500);
}

beforeEach(() => {
    socket.clear();
    localStorage.clear();
});
afterEach(() => {
    cleanup();
});

describe("LayoutView reports an empty view to its layout", () => {
    it("reports a view that loaded without entries as empty, but only after a moment", async () => {
        const { requests, reports } = renderElement(LIST, 0);
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        await settle(100);
        expect(reports).not.toContain(true);

        await waitFor(() => expect(reports.at(-1)).toBe(true));
    });

    it("does not report a view as empty while its first load runs", async () => {
        const list = deferred<unknown>();
        const { requests, reports } = renderElement(LIST, 0, {}, list.promise);
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        await longerThanTheSettleTime();
        expect(reports).not.toContain(true);

        await act(async () => { list.resolve(listOf(0)); });
        await waitFor(() => expect(reports.at(-1)).toBe(true));
    });

    it("does not report a view with entries as empty", async () => {
        const { requests, reports } = renderElement(LIST, 2);
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        await longerThanTheSettleTime();
        expect(reports).not.toContain(true);
        expect(reports.at(-1)).toBe(false);
    });

    it("does not report a view the viewer narrowed with a filter as empty", async () => {
        localStorage.setItem("views", JSON.stringify({ [LIST_HID]: { query: { filter: { _hid: "", fields: { state: { $eq: "late" } } } } } }));
        const { requests, reports } = renderElement(LIST, 0);
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        await longerThanTheSettleTime();
        expect(reports).not.toContain(true);
        expect(reports.at(-1)).toBe(false);
    });

    it("reports a view whose placement sets the filter as empty when it has no entries", async () => {
        const { requests, reports } = renderElement(LIST, 0, { filterOverride: { filter: { _hid: "", fields: { state: { $eq: "late" } } } } } as unknown as Partial<IElementViewVariant>);
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        expect(contentRequests(requests)[0]).toContain("late");
        await waitFor(() => expect(reports.at(-1)).toBe(true));
    });

    it("never reports a view of a type that loads its records itself as empty", async () => {
        const { requests, reports } = renderElement(PLAN, 0);
        await waitFor(() => expect(screen.getByTestId("view")).toBeDefined());
        await longerThanTheSettleTime();
        // The provider sends no list request for it, the view type loads its records itself.
        expect(contentRequests(requests)).toEqual([]);
        expect(reports).not.toContain(true);
        expect(reports.at(-1)).toBe(false);
    });
});
