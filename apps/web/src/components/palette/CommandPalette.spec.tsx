// @vitest-environment jsdom
import { useEffect, useState, type ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import type { PaletteCtx, PaletteItem, PalettePanelHost, PaletteSearchResult } from "./types";

/**
 * @file Specs of the search palette (Cmd/Ctrl+K): the shortcut opens and closes it with the caret in
 * the search input, a local source answers on every keystroke while a network source waits for the
 * debounce, the arrow keys move the choice and Enter runs the chosen item and closes the palette,
 * Escape closes it, a click on a row runs it and closes the palette (a record row is a `<div>`, so
 * its display may hold links), the type chips show the hit count per type and narrow the network
 * source to the picked type and hand the focus back to the input, the debounce sends one request for
 * quick typing, a late answer of an older query is dropped, and a search from a few minutes ago is
 * still there, selected (unless typed over while opening), when the palette opens again, but not
 * after five minutes. An empty search asks only the sources that answer an empty query (the rows
 * that lead back to a panel), and a search that starts with `/` asks only the sources of slash
 * commands, so no other hit comes between them (the hits of the sources not asked go). Back to the
 * search asks the sources again; a panel that closes itself also empties the search. The arrow keys
 * follow the rows in the order they are shown (grouped), the chip "Apps" and the type chips exclude
 * each other, and a local source that answers later loses its rows of the older text at once. An
 * arrow key on an empty list keeps the first row chosen for the rows that come later. Each opening
 * lets the sources read ahead (`prepare`) with the palette's query client.
 *
 * An item with a panel opens it in place of the results and leaves the palette open. Back to the
 * search, or the panel closing itself, unmounts it. Closing the palette, by the user or by the
 * panel hiding it, keeps the panel mounted and hidden with its state, and Cmd+K shows it again
 * within five minutes of the last close; after that the panel goes as with Back to the search and
 * the palette opens on an empty search with the row "Continue". No source is asked while a panel
 * is shown. Its "something new" marks the palette only while the palette is closed; opening the
 * palette or the panel going away clears the mark.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
// No built-in sources: the spec registers its own.
vi.mock("./sources", () => ({}));
// The record rows render through a display: only which display and values it gets is under test.
vi.mock("../displays/DisplayLoader", () => ({
    default: ({ displayId, values }: { displayId: string; values: { title?: string } }) => (
        <span data-testid="display">{`${displayId}|${values.title ?? ""}`}</span>
    ),
}));
// Type labels fall back to the capitalized entity name.
vi.mock("../../utils/useConfiguration", () => ({ default: () => ({ data: undefined, error: null }) }));
vi.mock("../../app/tabs/useTabNavigate", () => ({ default: () => ({ go: () => undefined, goToContent: () => undefined }) }));

const { default: CommandPalette } = await import("./CommandPalette");
const { registerPaletteSource } = await import("./registry");
const { paletteOpenAtom } = await import("../../app/AppContext");
const { palettePanelAtom, paletteNewsAtom } = await import("./paletteState");

const PLACEHOLDER = "Search records and navigation…";
const DISPLAY = "Display.65f000000000000000000002";

const executed: string[] = [];
const recordQueries: Array<{ query: string; types?: string[] }> = [];
/** Holds back the record source's answer for a query until the spec releases it. */
const recordGates = new Map<string, Promise<void>>();

function navItem(id: string, label: string): PaletteItem {
    return { id, label, group: "Navigation", iconName: "home", execute: () => { executed.push(id); } };
}

function recordItem(id: string, title: string, type: string): PaletteItem {
    return { id, label: title, group: "Records", type, displayId: DISPLAY, values: { _hid: id, title }, execute: () => { executed.push(id); } };
}

registerPaletteSource({
    id: "spec-navigation",
    weight: 400,
    instant: true,
    search: (query: string) => ["Orders", "Order settings", "Customers"]
        .filter((label) => label.toLowerCase().includes(query.toLowerCase()))
        .map((label) => navItem(`nav:${label}`, label)),
});
registerPaletteSource({
    id: "spec-records",
    weight: 300,
    search: async (query: string, ctx: PaletteCtx): Promise<PaletteSearchResult> => {
        recordQueries.push({ query, types: ctx.types });
        await recordGates.get(query);
        const all = [
            recordItem("rec:o1", "Order 1001", "shop__order"),
            recordItem("rec:c1", "Customer Ord", "shop__customer"),
        ].filter((item) => item.label.toLowerCase().includes(query.toLowerCase()));
        if (all.length === 0) {
            return { items: [], typeCounts: {} };
        }
        const items = ctx.types ? all.filter((item) => item.type !== undefined && ctx.types?.includes(item.type)) : all;
        return { items, typeCounts: ctx.types ? undefined : { shop__order: 12, shop__customer: 3 } };
    },
});

/** What the spec source answers for an empty search; empty unless a spec sets it. */
const emptyRows: PaletteItem[] = [];
const slashQueries: string[] = [];

registerPaletteSource({
    id: "spec-commands",
    weight: 50,
    emptyQuery: true,
    slashQuery: true,
    search: async (query: string): Promise<PaletteItem[]> => {
        if (!query.trim()) {
            return emptyRows;
        }
        if (!query.startsWith("/")) {
            return [];
        }
        slashQueries.push(query);
        return [navItem("cmd:ask", "/ask")];
    },
});

// App entries list above navigation and records (weight 500 like an app entry without one), here for "cust".
registerPaletteSource({
    id: "spec-apps",
    weight: 500,
    instant: true,
    search: (query: string): PaletteItem[] => query === "cust"
        ? [{ id: "app:note", label: `Note: ${query}`, group: "Apps", iconName: "edit_note", execute: () => { executed.push("app:note"); } }]
        : [],
});

function appItem(id: string, label: string, weight: number): PaletteItem {
    return { id, label, group: "Apps", iconName: "apps", weight, execute: () => { executed.push(id); } };
}

// Two app entries with their own weights, one above and one below navigation and records, for "custom".
registerPaletteSource({
    id: "spec-weighted-apps",
    weight: 500,
    instant: true,
    search: (query: string): PaletteItem[] => query === "custom"
        ? [appItem("app:high", "High entry", 800), appItem("app:low", "Low entry", 200)]
        : [],
});

/** Holds back the answer of the slow local source for a text until the spec releases it. */
const slowGates = new Map<string, Promise<void>>();

// A local source that answers later (as the app entries do while they are fetched), here for "late…".
registerPaletteSource({
    id: "spec-slow",
    weight: 450,
    instant: true,
    search: async (query: string): Promise<PaletteItem[]> => {
        if (!query.startsWith("late")) {
            return [];
        }
        await slowGates.get(query);
        return [appItem(`slow:${query}`, `Slow: ${query}`, 450)];
    },
});

/** The query client each opening of the palette handed to the sources to read ahead with. */
const prepared: QueryClient[] = [];

registerPaletteSource({
    id: "spec-prepare",
    instant: true,
    search: (): PaletteItem[] => [],
    prepare: (ctx: PaletteCtx) => { prepared.push(ctx.queryClient); },
});

/** How often the spec panel mounted and unmounted. */
const panelLife = { mounts: 0, unmounts: 0 };
/** The texts the panel source was asked for. */
const panelQueries: string[] = [];

/** A panel that shows what it got and keeps a count, so a remount would show. */
function SpecPanel({ question, host }: { question: string; host: PalettePanelHost }) {
    const [count, setCount] = useState(0);
    useEffect(() => {
        panelLife.mounts += 1;
        return () => { panelLife.unmounts += 1; };
    }, []);
    return (
        <div data-testid="spec-panel">
            <span>{`Question: ${question}`}</span>
            <span>{host.visible ? "Panel visible" : "Panel hidden"}</span>
            <span data-testid="opened-at">{String(host.openedAt)}</span>
            <button type="button" onClick={() => setCount((value) => value + 1)}>{`Count ${count}`}</button>
            <button type="button" onClick={host.notify}>Notify</button>
            <button type="button" onClick={host.close}>Done</button>
            <button type="button" onClick={host.hide}>Hide</button>
        </div>
    );
}

registerPaletteSource({
    id: "spec-panel",
    weight: 60,
    instant: true,
    search: (query: string): PaletteItem[] => {
        panelQueries.push(query);
        return query.startsWith("ask")
            ? [{
                id: "panel:ask",
                label: `Ask: ${query}`,
                group: "Apps",
                iconName: "help",
                panel: { id: "ask", title: "Ask the helper", iconName: "help", render: (host) => <SpecPanel question={query} host={host} /> },
            }]
            : [];
    },
});

function renderPalette() {
    const store = createStore();
    render(
        <QueryClientProvider client={new QueryClient()}>
            <Provider store={store}><CommandPalette /></Provider>
        </QueryClientProvider>,
    );
    return store;
}

function pressShortcut() {
    act(() => { fireEvent.keyDown(window, { key: "k", metaKey: true }); });
}

const input = () => screen.getByPlaceholderText(PLACEHOLDER) as HTMLInputElement;

function type(value: string) {
    act(() => { fireEvent.change(input(), { target: { value } }); });
}

function key(name: string) {
    act(() => { fireEvent.keyDown(input(), { key: name }); });
}

/** Let the debounce of the network sources run out and their answers arrive. */
async function settle() {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 260)); });
}

// jsdom does not lay out, so it has no scrollIntoView; the palette keeps the chosen row in view with it.
beforeAll(() => {
    Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
    panelLife.mounts = 0;
    panelLife.unmounts = 0;
    panelQueries.length = 0;
    slowGates.clear();
    executed.length = 0;
    recordQueries.length = 0;
    recordGates.clear();
    emptyRows.length = 0;
    slashQueries.length = 0;
    prepared.length = 0;
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("CommandPalette", () => {
    it("opens with Cmd+K with the caret in the search input and closes with Cmd+K again", async () => {
        const store = renderPalette();
        expect(screen.queryByPlaceholderText(PLACEHOLDER)).toBeNull();

        pressShortcut();
        expect(store.get(paletteOpenAtom)).toBe(true);
        await waitFor(() => expect(document.activeElement).toBe(input()));

        pressShortcut();
        expect(store.get(paletteOpenAtom)).toBe(false);
        await waitFor(() => expect(screen.queryByPlaceholderText(PLACEHOLDER)).toBeNull());
    });

    it("opens with Ctrl+K as well", () => {
        const store = renderPalette();
        act(() => { fireEvent.keyDown(window, { key: "K", ctrlKey: true }); });
        expect(store.get(paletteOpenAtom)).toBe(true);
    });

    it("shows a local source at once and a network source after the debounce", async () => {
        renderPalette();
        pressShortcut();
        expect(screen.getByText("Type to search…")).toBeTruthy();

        type("ord");
        expect(screen.getByText("Orders")).toBeTruthy();
        expect(screen.getByText("Order settings")).toBeTruthy();
        expect(screen.queryByText("Customers")).toBeNull();
        expect(screen.getByText("Navigation")).toBeTruthy();
        expect(recordQueries).toEqual([]);

        await settle();
        expect(recordQueries).toEqual([{ query: "ord", types: undefined }]);
        expect(screen.getByText("Records")).toBeTruthy();
        expect(screen.getAllByTestId("display").map((element) => element.textContent)).toEqual([
            `${DISPLAY}|Order 1001`,
            `${DISPLAY}|Customer Ord`,
        ]);
    });

    it("says so when nothing matches", async () => {
        renderPalette();
        pressShortcut();
        type("zzz");
        expect(screen.getByText("Searching…")).toBeTruthy();
        await settle();
        expect(screen.getByText("No results")).toBeTruthy();
    });

    it("moves the choice with the arrow keys and runs the chosen item with Enter", async () => {
        const store = renderPalette();
        pressShortcut();
        type("ord");
        await settle();

        // Orders, Order settings, Order 1001, Customer Ord: down three times, up once.
        key("ArrowDown");
        key("ArrowDown");
        key("ArrowDown");
        key("ArrowUp");
        key("Enter");

        expect(executed).toEqual(["rec:o1"]);
        expect(store.get(paletteOpenAtom)).toBe(false);
    });

    it("stops at the first and the last item", async () => {
        renderPalette();
        pressShortcut();
        type("ord");
        await settle();

        key("ArrowUp");
        key("Enter");
        expect(executed).toEqual(["nav:Orders"]);

        pressShortcut();
        for (let i = 0; i < 10; i++) {
            key("ArrowDown");
        }
        key("Enter");
        expect(executed).toEqual(["nav:Orders", "rec:c1"]);
    });

    it("keeps the first row chosen when an arrow key comes before any row", async () => {
        renderPalette();
        pressShortcut();
        let release: () => void = () => undefined;
        recordGates.set("1001", new Promise<void>((resolve) => { release = resolve; }));

        // Only the records answer "1001", and they are held back: the list is empty for the keys.
        type("1001");
        key("ArrowDown");
        key("ArrowDown");
        await settle();
        await act(async () => { release(); });
        await waitFor(() => expect(screen.getAllByTestId("display")).toHaveLength(1));
        key("Enter");

        expect(executed).toEqual(["rec:o1"]);
    });

    it("lets the sources read ahead each time it opens, with its query client", () => {
        renderPalette();
        expect(prepared).toEqual([]);

        pressShortcut();
        expect(prepared).toHaveLength(1);
        expect(prepared[0]).toBeInstanceOf(QueryClient);
        type("ord");
        expect(prepared).toHaveLength(1);

        pressShortcut();
        pressShortcut();
        expect(prepared).toHaveLength(2);
        expect(prepared[1]).toBe(prepared[0]);
    });

    it("runs an item on click and closes the palette", async () => {
        const store = renderPalette();
        pressShortcut();
        type("ord");
        act(() => { fireEvent.click(screen.getByText("Order settings")); });
        expect(executed).toEqual(["nav:Order settings"]);
        expect(store.get(paletteOpenAtom)).toBe(false);
    });

    it("renders a record row as a div, so its display may hold links, and runs it on click", async () => {
        const store = renderPalette();
        pressShortcut();
        type("ord");
        await settle();

        const display = screen.getAllByTestId("display")[0];
        const row = display.closest("[role='button']");
        expect(row?.tagName).toBe("DIV");
        expect(display.closest("button")).toBeNull();
        // Navigation rows stay buttons.
        expect(screen.getByText("Orders").closest("button")).not.toBeNull();

        act(() => { fireEvent.click(display); });
        expect(executed).toEqual(["rec:o1"]);
        expect(store.get(paletteOpenAtom)).toBe(false);
    });

    it("closes with Escape", async () => {
        const store = renderPalette();
        pressShortcut();
        await waitFor(() => expect(document.activeElement).toBe(input()));
        key("Escape");
        expect(store.get(paletteOpenAtom)).toBe(false);
    });

    it("shows a chip per type with its count and narrows the network source to a picked type", async () => {
        renderPalette();
        pressShortcut();
        type("ord");
        await settle();

        const orderChip = screen.getByText("Order (12)");
        expect(screen.getByText("Customer (3)")).toBeTruthy();
        // Without a chosen type every record row names its type.
        expect(screen.getAllByText("Order").length).toBeGreaterThan(0);

        act(() => { fireEvent.click(orderChip); });
        await settle();
        expect(recordQueries.at(-1)).toEqual({ query: "ord", types: ["shop__order"] });
        expect(screen.getAllByTestId("display").map((element) => element.textContent)).toEqual([`${DISPLAY}|Order 1001`]);
        // The chips keep the counts of the mix.
        expect(screen.getByText("Customer (3)")).toBeTruthy();
        // Navigation is not filtered.
        expect(screen.getByText("Orders")).toBeTruthy();
    });

    it("hands the focus back to the search input after a chip click", async () => {
        renderPalette();
        pressShortcut();
        type("ord");
        await settle();

        const chip = screen.getByText("Order (12)").closest("button");
        expect(chip).not.toBeNull();
        // A click focuses the chip in a browser; jsdom does not, so the spec does.
        act(() => { chip?.focus(); });
        act(() => { chip?.click(); });
        expect(document.activeElement).toBe(input());
    });

    it("sends one network request for quick typing, after the debounce", async () => {
        renderPalette();
        pressShortcut();
        // Fake timers keep the steps below the debounce, however slow the machine is.
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
            type("o");
            act(() => { vi.advanceTimersByTime(100); });
            type("or");
            act(() => { vi.advanceTimersByTime(100); });
            type("ord");
            act(() => { vi.advanceTimersByTime(199); });
            expect(recordQueries).toEqual([]);
            act(() => { vi.advanceTimersByTime(1); });
        } finally {
            vi.useRealTimers();
        }

        await settle();
        expect(recordQueries).toEqual([{ query: "ord", types: undefined }]);
    });

    it("drops a late answer of an older query", async () => {
        let releaseOld: () => void = () => undefined;
        recordGates.set("ord", new Promise<void>((resolve) => { releaseOld = resolve; }));
        renderPalette();
        pressShortcut();
        type("ord");
        // The request for "ord" is out but its answer is held back.
        await settle();
        expect(recordQueries).toEqual([{ query: "ord", types: undefined }]);

        type("customer");
        await settle();
        expect(screen.getAllByTestId("display").map((element) => element.textContent)).toEqual([`${DISPLAY}|Customer Ord`]);

        await act(async () => { releaseOld(); await Promise.resolve(); });
        await settle();
        expect(screen.getAllByTestId("display").map((element) => element.textContent)).toEqual([`${DISPLAY}|Customer Ord`]);
    });

    it("clears the search with the clear button", async () => {
        renderPalette();
        pressShortcut();
        type("ord");
        act(() => { fireEvent.click(screen.getByRole("button", { name: "Clear search" })); });
        expect(input().value).toBe("");
        expect(screen.getByText("Type to search…")).toBeTruthy();
    });

    it("keeps a recent search when it opens again", async () => {
        renderPalette();
        pressShortcut();
        type("ord");
        await settle();
        pressShortcut();
        await waitFor(() => expect(screen.queryByPlaceholderText(PLACEHOLDER)).toBeNull());

        pressShortcut();
        expect(input().value).toBe("ord");
        expect(screen.getByText("Orders")).toBeTruthy();
        // The kept search is selected, so typing replaces it.
        await waitFor(() => {
            expect(document.activeElement).toBe(input());
            expect([input().selectionStart, input().selectionEnd]).toEqual([0, 3]);
        });
    });

    it("does not select text typed while the palette opens", async () => {
        renderPalette();
        pressShortcut();
        type("ord");
        await settle();
        pressShortcut();
        await waitFor(() => expect(screen.queryByPlaceholderText(PLACEHOLDER)).toBeNull());

        // jsdom has no animations, so the opening would finish at once: hold it back with one
        // open animation that ends when the spec says so.
        let endAnimation: () => void = () => undefined;
        const animation = {
            finished: new Promise<void>((resolve) => { endAnimation = resolve; }),
            effect: { getTiming: () => ({ duration: 150, iterations: 1 }) },
            pending: false,
            playState: "finished",
        } as unknown as Animation;
        const prototype = Element.prototype as { getAnimations?: () => Animation[] };
        prototype.getAnimations = () => [animation];
        try {
            pressShortcut();
            // Typed before the opening has finished: the kept query is gone, so nothing is selected.
            type("ordx");
            await act(async () => { endAnimation(); await new Promise((resolve) => setTimeout(resolve, 50)); });
        } finally {
            delete prototype.getAnimations;
        }
        expect(input().value).toBe("ordx");
        expect([input().selectionStart, input().selectionEnd]).toEqual([4, 4]);
    });

    it("forgets the search after five minutes", async () => {
        renderPalette();
        pressShortcut();
        type("ord");
        await settle();
        pressShortcut();
        await waitFor(() => expect(screen.queryByPlaceholderText(PLACEHOLDER)).toBeNull());

        const later = Date.now() + 5 * 60 * 1000 + 1000;
        vi.spyOn(Date, "now").mockReturnValue(later);
        pressShortcut();
        expect(input().value).toBe("");
        expect(screen.getByText("Type to search…")).toBeTruthy();
    });
});

describe("CommandPalette app entries", () => {
    it("lists an app entry above navigation and records, so Enter runs it", async () => {
        renderPalette();
        pressShortcut();
        type("cust");
        await settle();

        const app = screen.getByText("Note: cust");
        expect(app.compareDocumentPosition(screen.getByText("Customers")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        key("Enter");
        expect(executed).toEqual(["app:note"]);
    });

    it("has a chip Apps that narrows the list to the app entries, only while there are some", async () => {
        renderPalette();
        pressShortcut();
        type("ord");
        await settle();
        expect(screen.queryByText("Apps (1)")).toBeNull();

        type("cust");
        await settle();
        const chip = screen.getByText("Apps (1)").closest("button");
        act(() => { chip?.click(); });

        expect(screen.getByText("Note: cust")).toBeTruthy();
        expect(screen.queryByText("Customers")).toBeNull();
        expect(screen.queryByTestId("display")).toBeNull();

        act(() => { chip?.click(); });
        expect(screen.getByText("Customers")).toBeTruthy();
    });

    // Rows are grouped by the first item of each group: Apps [High, Low], Navigation, Records.
    it("moves the arrow keys through the rows in the order they are shown", async () => {
        renderPalette();
        pressShortcut();
        type("custom");
        await settle();

        const rows = screen.getAllByText(/^(High entry|Low entry|Customers)$|Customer Ord/).map((element) => element.textContent);
        expect(rows).toEqual(["High entry", "Low entry", "Customers", `${DISPLAY}|Customer Ord`]);

        key("ArrowDown");
        expect(screen.getByText("Low entry").closest("button")?.hasAttribute("data-selected")).toBe(true);
        key("Enter");
        expect(executed).toEqual(["app:low"]);

        pressShortcut();
        key("ArrowDown");
        key("ArrowDown");
        key("Enter");
        expect(executed).toEqual(["app:low", "nav:Customers"]);
    });

    it("lets the chip Apps and the type chips exclude each other", async () => {
        renderPalette();
        pressShortcut();
        type("cust");
        await settle();
        const chip = (label: string) => screen.getByText(label).closest("button");

        act(() => { chip("Customer (3)")?.click(); });
        await settle();
        expect(recordQueries.at(-1)).toEqual({ query: "cust", types: ["shop__customer"] });

        // Apps on: the chosen type goes, and the records are asked without it.
        act(() => { chip("Apps (1)")?.click(); });
        await settle();
        expect(chip("Apps (1)")?.getAttribute("aria-pressed")).toBe("true");
        expect(chip("Customer (3)")?.getAttribute("aria-pressed")).toBe("false");
        expect(recordQueries.at(-1)).toEqual({ query: "cust", types: undefined });

        // A type chip switches Apps off.
        act(() => { chip("Order (12)")?.click(); });
        expect(chip("Apps (1)")?.getAttribute("aria-pressed")).toBe("false");
        expect(chip("Order (12)")?.getAttribute("aria-pressed")).toBe("true");
        expect(screen.getByText("Customers")).toBeTruthy();
    });

    // A source that answers later must not leave the rows of an older text: a quick Enter would run one.
    it("drops the rows of a local source that answers later at once, until its new answer is there", async () => {
        renderPalette();
        pressShortcut();
        type("late");
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
        expect(screen.getByText("Slow: late")).toBeTruthy();

        let release: () => void = () => undefined;
        slowGates.set("late question", new Promise<void>((resolve) => { release = resolve; }));
        type("late question");

        expect(screen.queryByText("Slow: late")).toBeNull();
        key("Enter");
        expect(executed).toEqual([]);

        await act(async () => { release(); await new Promise((resolve) => setTimeout(resolve, 0)); });
        expect(screen.getByText("Slow: late question")).toBeTruthy();
    });
});

describe("CommandPalette empty and slash searches", () => {
    it("lists the rows of the sources that answer an empty search, and asks no other source", async () => {
        emptyRows.push(navItem("continue:ask", "Continue: Why late?"));
        renderPalette();
        pressShortcut();
        await settle();

        expect(screen.getByText("Continue: Why late?")).toBeTruthy();
        expect(recordQueries).toEqual([]);
        key("Enter");
        expect(executed).toEqual(["continue:ask"]);
    });

    it("asks only the slash sources while the search starts with a slash", async () => {
        renderPalette();
        pressShortcut();
        type("/Ord");
        await settle();

        expect(slashQueries).toEqual(["/Ord"]);
        expect(recordQueries).toEqual([]);
        expect(screen.queryByText("Orders")).toBeNull();
        expect(screen.getByText("/ask")).toBeTruthy();
    });

    it("drops the hits of the sources it does not ask when the search turns into a slash command", async () => {
        renderPalette();
        pressShortcut();
        type("Ord");
        await settle();
        expect(screen.getByText("Orders")).toBeTruthy();

        type("/Ord");
        await settle();

        expect(screen.queryByText("Orders")).toBeNull();
        expect(screen.queryByText("Order 1001")).toBeNull();
        key("Enter");
        expect(executed).toEqual(["cmd:ask"]);
    });

    it("asks every source again for a search without a slash", async () => {
        renderPalette();
        pressShortcut();
        type("Ord");
        await settle();

        expect(slashQueries).toEqual([]);
        expect(recordQueries.map(({ query }) => query)).toEqual(["Ord"]);
        expect(screen.getByText("Orders")).toBeTruthy();
    });
});

describe("CommandPalette panels", () => {
    const panel = () => screen.queryByTestId("spec-panel");
    const button = (name: string) => screen.getByRole("button", { name, hidden: true });

    /** Escape on whatever has the focus, as the user presses it. */
    function escape() {
        act(() => { fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }); });
    }

    /** Opens the palette, asks, and opens the panel with Enter. */
    async function openPanel() {
        const store = renderPalette();
        pressShortcut();
        type("ask why");
        key("Enter");
        await waitFor(() => expect(panel()).not.toBeNull());
        return store;
    }

    it("opens the panel of a chosen item in place of the results and stays open", async () => {
        const store = await openPanel();

        expect(store.get(paletteOpenAtom)).toBe(true);
        expect(screen.getByText("Question: ask why")).toBeTruthy();
        expect(screen.getByText("Panel visible")).toBeTruthy();
        expect(screen.getByText("Ask the helper")).toBeTruthy();
        // The panel takes the place of the search and its results.
        expect(screen.queryByPlaceholderText(PLACEHOLDER)).toBeNull();
        expect(screen.queryByText("Ask: ask why")).toBeNull();
        expect(store.get(palettePanelAtom)?.id).toBe("ask");
    });

    it("tells the panel when its item was chosen, anew for each choice", async () => {
        await openPanel();
        const first = Number(screen.getByTestId("opened-at").textContent);
        expect(first).toBeGreaterThan(0);

        act(() => { fireEvent.click(button("Back to search")); });
        await new Promise((resolve) => setTimeout(resolve, 5));
        type("ask again");
        key("Enter");
        await waitFor(() => expect(panel()).not.toBeNull());

        expect(Number(screen.getByTestId("opened-at").textContent)).toBeGreaterThan(first);
    });

    it("opens the panel on a click too", async () => {
        renderPalette();
        pressShortcut();
        type("ask how");
        act(() => { fireEvent.click(screen.getByText("Ask: ask how")); });

        await waitFor(() => expect(screen.getByText("Question: ask how")).toBeTruthy());
    });

    it("goes back to the search with the back button and unmounts the panel", async () => {
        const store = await openPanel();

        act(() => { fireEvent.click(button("Back to search")); });

        await waitFor(() => expect(panel()).toBeNull());
        expect(panelLife.unmounts).toBe(1);
        expect(store.get(palettePanelAtom)).toBeNull();
        expect(store.get(paletteOpenAtom)).toBe(true);
        expect(input().value).toBe("ask why");
        expect(screen.getByText("Ask: ask why")).toBeTruthy();
    });

    it("asks no source while a panel is shown, also when the palette opens on it again", async () => {
        await openPanel();
        await settle();
        const asked = panelQueries.length;

        escape();
        await waitFor(() => expect(screen.getByText("Panel hidden")).toBeTruthy());
        pressShortcut();
        await waitFor(() => expect(screen.getByText("Panel visible")).toBeTruthy());
        await settle();

        expect(recordQueries).toEqual([]);
        expect(panelQueries.length).toBe(asked);
    });

    it("searches again when it goes back to the search, so the hits are fresh", async () => {
        await openPanel();
        await settle();
        const before = recordQueries.length;

        act(() => { fireEvent.click(button("Back to search")); });
        await settle();

        expect(recordQueries.length).toBe(before + 1);
        expect(recordQueries.at(-1)?.query).toBe("ask why");
    });

    it("keeps the panel mounted and hidden while the palette is closed, and Cmd+K shows it again", async () => {
        const store = await openPanel();
        act(() => { fireEvent.click(button("Count 0")); });

        escape();
        expect(store.get(paletteOpenAtom)).toBe(false);
        await waitFor(() => expect(screen.getByText("Panel hidden", { exact: true })).toBeTruthy());
        expect(panel()?.closest("[hidden]")).not.toBeNull();

        pressShortcut();
        await waitFor(() => expect(screen.getByText("Panel visible")).toBeTruthy());
        expect(panel()?.closest("[hidden]")).toBeNull();
        expect(button("Count 1")).toBeTruthy();
        expect(panelLife).toEqual({ mounts: 1, unmounts: 0 });
    });

    it("shows the panel again when the palette opens within five minutes", async () => {
        await openPanel();
        act(() => { fireEvent.click(button("Count 0")); });
        escape();
        await waitFor(() => expect(screen.getByText("Panel hidden")).toBeTruthy());

        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 4 * 60 * 1000);
        pressShortcut();

        await waitFor(() => expect(screen.getByText("Panel visible")).toBeTruthy());
        expect(button("Count 1")).toBeTruthy();
        expect(panelLife).toEqual({ mounts: 1, unmounts: 0 });
    });

    // Left for more than five minutes: the panel goes as with Back to search (its conversation stays
    // with the panel's own keeper) and the palette opens on a fresh empty search with the row "Continue".
    it("drops a panel left for more than five minutes when the palette opens, and shows an empty search", async () => {
        const store = await openPanel();
        emptyRows.push(navItem("continue:ask", "Continue: ask why"));
        escape();
        await waitFor(() => expect(screen.getByText("Panel hidden")).toBeTruthy());
        act(() => { fireEvent.click(button("Notify")); });
        expect(store.get(paletteNewsAtom)).toBe(true);

        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5 * 60 * 1000 + 1000);
        pressShortcut();

        await waitFor(() => expect(panel()).toBeNull());
        expect(store.get(paletteOpenAtom)).toBe(true);
        expect(store.get(palettePanelAtom)).toBeNull();
        expect(store.get(paletteNewsAtom)).toBe(false);
        expect(panelLife).toEqual({ mounts: 1, unmounts: 1 });
        expect(input().value).toBe("");
        await settle();
        expect(screen.getByText("Continue: ask why")).toBeTruthy();
        expect(screen.queryByText("Ask: ask why")).toBeNull();
    });

    // The time counts from the last close: a palette that stayed open a long while was in use.
    it("counts the five minutes from the last close of the palette", async () => {
        await openPanel();
        const start = Date.now();
        const now = vi.spyOn(Date, "now").mockReturnValue(start + 10 * 60 * 1000);
        escape();
        await waitFor(() => expect(screen.getByText("Panel hidden")).toBeTruthy());

        now.mockReturnValue(start + 11 * 60 * 1000);
        pressShortcut();

        await waitFor(() => expect(screen.getByText("Panel visible")).toBeTruthy());
        expect(panelLife).toEqual({ mounts: 1, unmounts: 0 });
    });

    it("closes the panel when it asks to and shows an empty search, freshly asked", async () => {
        const store = await openPanel();
        emptyRows.push(navItem("continue:other", "Continue: Something else"));

        act(() => { fireEvent.click(button("Done")); });
        await settle();

        await waitFor(() => expect(panel()).toBeNull());
        expect(store.get(paletteOpenAtom)).toBe(true);
        expect(input().value).toBe("");
        expect(screen.getByText("Continue: Something else")).toBeTruthy();
    });

    it("unmounts a hidden panel that closes itself while the palette is closed", async () => {
        const store = await openPanel();
        escape();
        await waitFor(() => expect(screen.getByText("Panel hidden")).toBeTruthy());

        act(() => { fireEvent.click(button("Done")); });

        await waitFor(() => expect(panel()).toBeNull());
        expect(store.get(palettePanelAtom)).toBeNull();
        expect(panelLife.unmounts).toBe(1);
    });

    // A record link in a panel opens the record and gets the palette out of the way, panel kept.
    it("closes the palette and keeps the panel when the panel hides it", async () => {
        const store = await openPanel();
        act(() => { fireEvent.click(button("Count 0")); });

        act(() => { fireEvent.click(button("Hide")); });

        expect(store.get(paletteOpenAtom)).toBe(false);
        await waitFor(() => expect(screen.getByText("Panel hidden")).toBeTruthy());
        expect(store.get(palettePanelAtom)?.id).toBe("ask");
        pressShortcut();
        await waitFor(() => expect(screen.getByText("Panel visible")).toBeTruthy());
        expect(button("Count 1")).toBeTruthy();
        expect(panelLife).toEqual({ mounts: 1, unmounts: 0 });
    });

    // The mark belongs to the panel: when the panel goes, nothing new waits behind the trigger.
    it("drops the mark of something new when the panel goes away", async () => {
        const store = await openPanel();
        escape();
        await waitFor(() => expect(screen.getByText("Panel hidden")).toBeTruthy());
        act(() => { fireEvent.click(button("Notify")); });
        expect(store.get(paletteNewsAtom)).toBe(true);

        act(() => { fireEvent.click(button("Done")); });

        expect(store.get(paletteNewsAtom)).toBe(false);
    });

    it("marks something new only while the palette is closed, and opening it clears the mark", async () => {
        const store = await openPanel();

        act(() => { fireEvent.click(button("Notify")); });
        expect(store.get(paletteNewsAtom)).toBe(false);

        escape();
        await waitFor(() => expect(screen.getByText("Panel hidden")).toBeTruthy());
        act(() => { fireEvent.click(button("Notify")); });
        expect(store.get(paletteNewsAtom)).toBe(true);

        pressShortcut();
        await waitFor(() => expect(store.get(paletteNewsAtom)).toBe(false));
    });
});
