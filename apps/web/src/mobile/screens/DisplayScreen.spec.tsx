import type { QueryFunctionContext } from "@tanstack/react-query";
import type { IValues } from "herp-types";
import { describe, it, expect, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Unit tests of the display screen: record context for children, default and fallback
 * display, a shell-chosen display, and keeping the display after a failed refetch.
 */

// Local-only providers: the server sync is not under test.
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));

// Stands in for what a display renders: a view whose base filter reads `contentId`, a widget
// reading the record's values.
vi.mock("../../components/displays/Display", async () => {
    const { useDataContextById } = await import("../../app/dataContext/DataContext");
    return {
        default: function DisplayProbe() {
            const contentId = useDataContextById<{ _hid: string; contentId?: string }>("contentId");
            const contentValues = useDataContextById<IValues>("contentValues");
            return <div data-testid="probe">{`${contentId?.contentId ?? "-"}|${String(contentValues?.number ?? "-")}`}</div>;
        },
    };
});

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { TranslationProvider } = await import("../../components/translation/Translation");
const { default: DisplayScreen } = await import("./DisplayScreen");

const CONTENT_HID = "Content__shop__order.65f000000000000000000009";
const ENTITY_HID = "Entity.65f000000000000000000001";
const DEFAULT_DISPLAY_HID = "Display.65f000000000000000000002";
const FIRST_DISPLAY_HID = "Display.65f000000000000000000003";
const FIELDS = {
    number: { _hid: "Field.65f00000000000000000000a", type: "field", fieldType: "string", name: "number", label: "Number" },
};

function displayDoc(hid: string) {
    return { _hid: hid, type: "display", bundle: "shop", name: "order", label: "Order", entity: { _hid: ENTITY_HID, fields: FIELDS } };
}

function serverWith(entity: Record<string, unknown>, state: { offline: boolean } = { offline: false }) {
    const requested: string[] = [];
    const queryFn = vi.fn(async ({ queryKey }: QueryFunctionContext) => {
        const path = String(queryKey[0]);
        requested.push(path);
        if (state.offline) throw new Error("offline");
        if (path === "/entities/shop/order") return entity;
        if (path === "/displays") return [displayDoc(FIRST_DISPLAY_HID)];
        if (path.startsWith("/displays/")) return displayDoc(path.slice("/displays/".length));
        if (path === `/content/shop/order/${CONTENT_HID}`) return { _hid: CONTENT_HID, number: "A-17" };
        throw new Error(`unexpected request ${path}`);
    });
    const client = new QueryClient({ defaultOptions: { queries: { queryFn, retry: false } } });
    return { client, requested };
}

function renderScreen(client: QueryClient, props: { displayHid?: string; onLoaded: (title?: string) => void }) {
    return render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <TranslationProvider enabled={false}>
                    <DataContextProvider contextName="root">
                        <DisplayScreen contentHid={CONTENT_HID} {...props} />
                    </DataContextProvider>
                </TranslationProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

describe("DisplayScreen", () => {
    it("gives the display the record as contentId and contentValues, like the display page", async () => {
        const { client, requested } = serverWith({ _hid: ENTITY_HID, label: "Order", defaultDisplay: DEFAULT_DISPLAY_HID });
        const onLoaded = vi.fn();
        renderScreen(client, { onLoaded });

        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe(`${CONTENT_HID}|A-17`));
        expect(requested).toContain(`/displays/${DEFAULT_DISPLAY_HID}`);
        await waitFor(() => expect(onLoaded).toHaveBeenCalledWith("Order"));
    });

    it("falls back to the entity's first display without a default", async () => {
        const { client, requested } = serverWith({ _hid: ENTITY_HID, label: "Order" });
        renderScreen(client, { onLoaded: vi.fn() });

        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe(`${CONTENT_HID}|A-17`));
        expect(requested).toContain(`/displays/${FIRST_DISPLAY_HID}`);
    });

    it("uses the display the shell names", async () => {
        const named = "Display.65f000000000000000000004";
        const { client, requested } = serverWith({ _hid: ENTITY_HID, label: "Order", defaultDisplay: DEFAULT_DISPLAY_HID });
        renderScreen(client, { displayHid: named, onLoaded: vi.fn() });

        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe(`${CONTENT_HID}|A-17`));
        expect(requested).toContain(`/displays/${named}`);
        expect(requested).not.toContain(`/displays/${DEFAULT_DISPLAY_HID}`);
        expect(requested).not.toContain("/displays");
    });

    it("keeps the rendered display when a background refetch fails", async () => {
        const state = { offline: false };
        const { client } = serverWith({ _hid: ENTITY_HID, label: "Order", defaultDisplay: DEFAULT_DISPLAY_HID }, state);
        renderScreen(client, { onLoaded: vi.fn() });
        await waitFor(() => expect(screen.getByTestId("probe").textContent).toBe(`${CONTENT_HID}|A-17`));

        // Resume with the network still down: every query refetches and fails.
        state.offline = true;
        await act(async () => {
            await client.invalidateQueries();
        });

        await screen.findByText("The record could not be refreshed.");
        expect(screen.getByTestId("probe").textContent).toBe(`${CONTENT_HID}|A-17`);
        expect(screen.queryByText("The record could not be loaded.")).toBeNull();
        expect(screen.queryByText("The display could not be loaded.")).toBeNull();
    });
});
