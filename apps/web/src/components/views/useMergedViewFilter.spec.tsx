import type { IFilter, ISchema, IValues } from "herp-types";
import type { IMergedViewFilter, IMergedViewFilterInput } from "./useMergedViewFilter";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Tests the hook that merges the filters of a view without the view provider around it, like
 * a planner or a calendar calls it. The view filter and the placement filter make the base filter.
 * The live filter of the user comes on top, also alone. Context values are resolved, empty values
 * are dropped, and the gate says when the caller must wait. Two callers side by side get their own
 * result, also two calls in one component. A changed view filter, placement filter or live filter
 * gives a new result, and the result object stays the same on a render with the same input.
 * The second block tests the last sendable filter. The hook keeps it only while the caller has a
 * request path, so it never holds a placeholder. The third block tests a list of view filter texts,
 * like a caller outside a view provider passes the view filter and the filter of a calendar source.
 * Each text is its own `$and` branch.
 */

// The data contexts stay local. The server sync is not under test.
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../translation/Translation", async () => {
    const { translateText } = await import("herp-expressions");
    return {
        default: ({ children, replace }: { children: string; replace?: Record<string, unknown> }) => <>{translateText(children, replace ?? {})}</>,
        t: (text: string, replace?: Record<string, unknown>) => translateText(text, replace ?? {}),
        useT: () => (text: string, replace?: Record<string, unknown>) => translateText(text, replace ?? {}),
        getTranslations: () => ({}),
        reportMissingTranslationKey: () => undefined,
    };
});

const { DataContextProvider, useDataContextClear, useDataContextSet } = await import("../../app/dataContext/DataContext");
const { SystemLogMessagesProvider, useSystemLogMessagesState } = await import("../systemLogMessages/SystemLogMessagesContext");
const { CONTEXT_WAIT_GRACE_MS } = await import("../../app/dataContext/useContextRequestGate");
const { default: useMergedViewFilter } = await import("./useMergedViewFilter");

const USER_HID = "Content__system__users.65f000000000000000000001";
const PRODUCT_HID = "Content__shop__products.65f000000000000000000003";
const REQUEST_PATH = "content/shop/orders";
const pill = (key: string, path: string): string => `{{context(${key}:${path};defaultValue:Could not resolve ${key}:${path} )}}`;
const filterText = (fields: Record<string, unknown>): string => JSON.stringify({ _hid: "", fields });
const filterOf = (fields: Record<string, unknown>): IFilter => ({ _hid: "", fields } as IFilter);
const OPEN_FILTER = filterText({ open: { $eq: true } });
const USER_FILTER = filterText({ createdBy: { $eq: pill("currentUser", "/currentUser") } });

/** Publishes `currentUser` like CurrentUserContextPublisher, or clears it without a hid. */
function CurrentUser({ hid }: { hid?: string }) {
    const [setContext] = useDataContextSet("currentUser");
    const clear = useDataContextClear("currentUser");
    useEffect(() => {
        if (hid) setContext({ _hid: hid, currentUser: hid } as IValues, {} as ISchema);
        else clear();
    }, [hid, setContext, clear]);
    return null;
}

/** Publishes `formValues` like a form with the given field values. */
function FormValues({ values }: { values: IValues }) {
    const [setContext] = useDataContextSet("formValues");
    useEffect(() => {
        setContext(values, {} as ISchema);
    }, [values, setContext]);
    return null;
}

/** Calls the hook and hands every result to the test. */
function Caller({ input, onResult }: { input: IMergedViewFilterInput; onResult: (result: IMergedViewFilter) => void }) {
    onResult(useMergedViewFilter(input));
    return null;
}

/** Calls the hook twice in one component, like a calendar with two sources. */
function Twice({ first, second, onResult }: {
    first: IMergedViewFilterInput;
    second: IMergedViewFilterInput;
    onResult: (index: number, result: IMergedViewFilter) => void;
}) {
    onResult(0, useMergedViewFilter(first));
    onResult(1, useMergedViewFilter(second));
    return null;
}

function LogProbe() {
    const { messages } = useSystemLogMessagesState();
    return <span data-testid="log">{JSON.stringify(messages.map(({ message }) => message))}</span>;
}

type Scene = {
    /** One hook call per entry, side by side in one tree. */
    callers: IMergedViewFilterInput[];
    userHid?: string;
    formValues?: IValues;
    /** False renders the callers without any data context around them. */
    dataContext?: boolean;
    /** True calls the hook for the two callers in one component. */
    together?: boolean;
};

/** Renders the callers. `update` renders them again with a changed scene. */
function renderCallers(scene: Scene) {
    const store = createStore();
    const results: IMergedViewFilter[][] = scene.callers.map(() => []);
    const tree = ({ callers, userHid, formValues, dataContext = true, together = false }: Scene) => {
        const hooks = together
            ? <Twice first={callers[0]} second={callers[1]} onResult={(index, result) => results[index].push(result)} />
            : callers.map((input, index) => (
                <Caller key={index} input={input} onResult={(result) => results[index].push(result)} />
            ));
        return (
            <Provider store={store}>
                <SystemLogMessagesProvider>
                    {dataContext
                        ? <DataContextProvider contextName="root">
                            <CurrentUser hid={userHid} />
                            {formValues && <FormValues values={formValues} />}
                            {hooks}
                        </DataContextProvider>
                        : hooks}
                    <LogProbe />
                </SystemLogMessagesProvider>
            </Provider>
        );
    };
    let current = scene;
    const rendered = render(tree(current));
    return {
        all: (index = 0): IMergedViewFilter[] => results[index],
        latest: (index = 0): IMergedViewFilter => results[index][results[index].length - 1],
        update: (next: Partial<Scene>) => {
            current = { ...current, ...next };
            rendered.rerender(tree(current));
        },
        log: (): string[] => JSON.parse(rendered.getByTestId("log").textContent ?? "[]") as string[],
    };
}

const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

describe("useMergedViewFilter", () => {
    it("merges the view filter and the placement filter into the base filter", async () => {
        const { latest } = renderCallers({
            callers: [{ viewFilter: OPEN_FILTER, placementFilter: filterText({ state: { $eq: "new" } }), requestPath: REQUEST_PATH }],
            userHid: USER_HID,
        });

        await waitFor(() => expect(latest().gate.blocked).toBe(false));
        expect(latest().baseFilter).toEqual(filterOf({ open: { $eq: true }, state: { $eq: "new" } }));
        expect(latest().liveFilter).toBeUndefined();
        expect(latest().filter).toEqual(latest().baseFilter);
    });

    it("resolves the live filter of the user and merges it with the base filter", async () => {
        const { latest } = renderCallers({
            callers: [{ viewFilter: OPEN_FILTER, liveFilter: JSON.parse(USER_FILTER) as IFilter, requestPath: REQUEST_PATH }],
            userHid: USER_HID,
        });

        await waitFor(() => expect(latest().gate.blocked).toBe(false));
        expect(latest().liveFilter).toEqual(filterOf({ createdBy: { $eq: USER_HID } }));
        expect(latest().filter).toEqual(filterOf({ open: { $eq: true }, createdBy: { $eq: USER_HID } }));
    });

    it("waits for a context value and resolves it once it is published", async () => {
        const { latest, update } = renderCallers({ callers: [{ viewFilter: USER_FILTER, requestPath: REQUEST_PATH }] });

        await settle();
        expect(latest().gate.blocked).toBe(true);
        expect(latest().gate.stalled).toBe(false);
        expect(latest().gate.waitingFor).toEqual(["currentUser:/currentUser"]);

        update({ userHid: USER_HID });
        await waitFor(() => expect(latest().gate.blocked).toBe(false));
        expect(latest().gate.waitingFor).toEqual([]);
        expect(latest().baseFilter).toEqual(filterOf({ createdBy: { $eq: USER_HID } }));
        expect(JSON.stringify(latest().filter)).not.toContain("Could not resolve");
    });

    it("resolves a live filter with a context value also without a view filter and waits for it", async () => {
        const { latest, update } = renderCallers({ callers: [{ liveFilter: JSON.parse(USER_FILTER) as IFilter, requestPath: REQUEST_PATH }] });

        await settle();
        expect(latest().gate.blocked).toBe(true);
        expect(latest().gate.waitingFor).toEqual(["currentUser:/currentUser"]);

        update({ userHid: USER_HID });
        await waitFor(() => expect(latest().gate.blocked).toBe(false));
        expect(latest().baseFilter).toBeUndefined();
        expect(latest().liveFilter).toEqual(filterOf({ createdBy: { $eq: USER_HID } }));
        expect(latest().filter).toEqual(filterOf({ createdBy: { $eq: USER_HID } }));
    });

    it("drops the condition of an empty fallback in the live filter", async () => {
        const { latest } = renderCallers({
            callers: [{
                liveFilter: filterOf({ product: { $eq: "{{context(formValues:/product;defaultValue:)}}" }, state: { $eq: "open" } }),
                requestPath: REQUEST_PATH,
            }],
            userHid: USER_HID,
            formValues: { _hid: "" },
        });

        await waitFor(() => expect(latest().liveFilter).toBeDefined());
        expect(latest().gate.blocked).toBe(false);
        expect(latest().liveFilter).toEqual(filterOf({ state: { $eq: "open" } }));
        expect(latest().filter).toEqual(filterOf({ state: { $eq: "open" } }));
    });

    it("drops empty values of both filters, also the condition of an empty fallback", async () => {
        const { latest } = renderCallers({
            callers: [{
                viewFilter: filterText({ product: { $eq: "{{context(formValues:/product;defaultValue:)}}" }, state: { $in: ["open", ""] } }),
                liveFilter: filterOf({ title: { $eq: "" }, kind: { $eq: "a" } }),
                requestPath: REQUEST_PATH,
            }],
            userHid: USER_HID,
            formValues: { _hid: "" },
        });

        await waitFor(() => expect(latest().baseFilter).toBeDefined());
        expect(latest().gate.blocked).toBe(false);
        expect(latest().baseFilter).toEqual(filterOf({ state: { $in: ["open"] } }));
        expect(latest().liveFilter).toEqual(filterOf({ kind: { $eq: "a" } }));
        expect(latest().filter).toEqual(filterOf({ state: { $in: ["open"] }, kind: { $eq: "a" } }));
    });

    it("uses a live filter without expressions as it is, also without a data context", () => {
        const { latest } = renderCallers({
            callers: [{ liveFilter: filterOf({ state: { $eq: "open" } }), requestPath: REQUEST_PATH }],
            dataContext: false,
        });

        expect(latest().gate.blocked).toBe(false);
        expect(latest().baseFilter).toBeUndefined();
        expect(latest().filter).toEqual(filterOf({ state: { $eq: "open" } }));
    });

    it("waits when its filter needs a data context and none is in reach", () => {
        const { latest } = renderCallers({ callers: [{ viewFilter: OPEN_FILTER, requestPath: REQUEST_PATH }], dataContext: false });

        expect(latest().gate.blocked).toBe(true);
        expect(latest().baseFilter).toBeUndefined();
    });

    it("never waits without a request path", async () => {
        const { latest } = renderCallers({ callers: [{ viewFilter: USER_FILTER }] });

        await settle();
        expect(latest().gate.blocked).toBe(false);
        expect(latest().gate.waitingFor).toEqual([]);
    });

    it("ignores a filter text that is no JSON", async () => {
        const { latest } = renderCallers({
            callers: [{ viewFilter: "not json", placementFilter: OPEN_FILTER, requestPath: REQUEST_PATH }],
            userHid: USER_HID,
        });

        await waitFor(() => expect(latest().gate.blocked).toBe(false));
        expect(latest().baseFilter).toEqual(filterOf({ open: { $eq: true } }));
    });

    it("waits with the hint of an error pill and gives no filter", async () => {
        const { latest } = renderCallers({
            callers: [{ viewFilter: filterText({ product: { $eq: "{{context(formValues:/product;error:Pick a product first)}}" } }), requestPath: REQUEST_PATH }],
            userHid: USER_HID,
            formValues: { _hid: "" },
        });

        await waitFor(() => expect(latest().gate.error).toBe("Pick a product first"));
        expect(latest().gate.blocked).toBe(true);
        expect(latest().filter).toBeUndefined();
    });

    it("says when the wait stalled and logs a key nobody publishes with the name of the caller", async () => {
        const { latest, log } = renderCallers({
            callers: [{ viewFilter: filterText({ product: { $eq: pill("contentId", "/contentId") } }), requestPath: REQUEST_PATH, diagnostic: "Planner backlog" }],
            userHid: USER_HID,
        });

        await settle();
        expect(latest().gate.stalled).toBe(false);
        await waitFor(() => expect(latest().gate.stalled).toBe(true), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        expect(latest().gate.waitingFor).toEqual(["contentId:/contentId"]);
        await waitFor(() => expect(log()).toHaveLength(1));
        expect(log()[0]).toContain("Planner backlog");
        expect(log()[0]).toContain("contentId:/contentId");
    });

    it("gives two callers side by side their own filters", async () => {
        const { latest } = renderCallers({
            callers: [
                { viewFilter: OPEN_FILTER, liveFilter: filterOf({ day: { $eq: "monday" } }), requestPath: REQUEST_PATH },
                { viewFilter: OPEN_FILTER, liveFilter: filterOf({ product: { $eq: pill("formValues", "/product") } }), requestPath: "content/shop/capacities" },
            ],
            userHid: USER_HID,
            formValues: { _hid: "" },
        });

        await waitFor(() => expect(latest(0).gate.blocked).toBe(false));
        expect(latest(0).filter).toEqual(filterOf({ open: { $eq: true }, day: { $eq: "monday" } }));
        expect(latest(1).gate.blocked).toBe(true);
        expect(latest(1).gate.waitingFor).toEqual(["formValues:/product"]);
    });

    it("gives two calls in one component their own filters", async () => {
        const { all, latest, update } = renderCallers({
            callers: [
                { viewFilter: OPEN_FILTER, liveFilter: filterOf({ day: { $eq: "monday" } }), requestPath: REQUEST_PATH },
                { placementFilter: filterText({ product: { $eq: pill("formValues", "/product") } }), requestPath: "content/shop/capacities" },
            ],
            together: true,
            userHid: USER_HID,
            formValues: { _hid: "" },
        });

        await waitFor(() => expect(latest(0).gate.blocked).toBe(false));
        expect(latest(0).filter).toEqual(filterOf({ open: { $eq: true }, day: { $eq: "monday" } }));
        await settle();
        expect(latest(1).gate.blocked).toBe(true);
        expect(latest(1).gate.waitingFor).toEqual(["formValues:/product"]);

        update({ formValues: { _hid: "", product: PRODUCT_HID } as IValues });
        await waitFor(() => expect(latest(1).gate.blocked).toBe(false));
        expect(latest(1).baseFilter).toEqual(filterOf({ product: { $eq: PRODUCT_HID } }));
        expect(latest(1).filter).toEqual(filterOf({ product: { $eq: PRODUCT_HID } }));
        expect(latest(0).filter).toEqual(filterOf({ open: { $eq: true }, day: { $eq: "monday" } }));

        // No result of one call ever holds a condition of the other call.
        expect(all(1).some((result) => /"(open|day)"/.test(JSON.stringify(result)))).toBe(false);
        expect(all(0).some((result) => JSON.stringify(result).includes('"product"'))).toBe(false);
    });

    it("follows a new view filter and a new placement filter", async () => {
        const placement = (state: string) => filterText({ state: { $eq: state } });
        const { latest, update } = renderCallers({
            callers: [{ viewFilter: OPEN_FILTER, placementFilter: placement("new"), requestPath: REQUEST_PATH }],
            userHid: USER_HID,
        });
        await waitFor(() => expect(latest().filter).toEqual(filterOf({ open: { $eq: true }, state: { $eq: "new" } })));

        update({ callers: [{ viewFilter: filterText({ open: { $eq: false } }), placementFilter: placement("new"), requestPath: REQUEST_PATH }] });
        await waitFor(() => expect(latest().filter).toEqual(filterOf({ open: { $eq: false }, state: { $eq: "new" } })));

        update({ callers: [{ viewFilter: filterText({ open: { $eq: false } }), placementFilter: placement("done"), requestPath: REQUEST_PATH }] });
        await waitFor(() => expect(latest().filter).toEqual(filterOf({ open: { $eq: false }, state: { $eq: "done" } })));
    });

    it("follows a live filter that switches from one context value to another", async () => {
        const { latest, update } = renderCallers({
            callers: [{ liveFilter: filterOf({ createdBy: { $eq: pill("currentUser", "/currentUser") } }), requestPath: REQUEST_PATH }],
            userHid: USER_HID,
            formValues: { _hid: "", product: PRODUCT_HID } as IValues,
        });
        await waitFor(() => expect(latest().filter).toEqual(filterOf({ createdBy: { $eq: USER_HID } })));

        update({ callers: [{ liveFilter: filterOf({ product: { $eq: pill("formValues", "/product") } }), requestPath: REQUEST_PATH }] });
        await waitFor(() => expect(latest().filter).toEqual(filterOf({ product: { $eq: PRODUCT_HID } })));
    });

    it("follows a new live filter and a value that comes later", async () => {
        const { latest, update } = renderCallers({
            callers: [{ viewFilter: OPEN_FILTER, requestPath: REQUEST_PATH }],
            userHid: USER_HID,
            formValues: { _hid: "" },
        });
        await waitFor(() => expect(latest().gate.blocked).toBe(false));

        update({ callers: [{ viewFilter: OPEN_FILTER, liveFilter: filterOf({ product: { $eq: pill("formValues", "/product") } }), requestPath: REQUEST_PATH }] });
        await settle();
        expect(latest().gate.blocked).toBe(true);

        update({ formValues: { _hid: "", product: PRODUCT_HID } as IValues });
        await waitFor(() => expect(latest().gate.blocked).toBe(false));
        expect(latest().filter).toEqual(filterOf({ open: { $eq: true }, product: { $eq: PRODUCT_HID } }));
    });

    it("gives the same result object on a render with the same input", async () => {
        const input: IMergedViewFilterInput = { viewFilter: OPEN_FILTER, liveFilter: filterOf({ state: { $eq: "open" } }), requestPath: REQUEST_PATH };
        const { latest, update } = renderCallers({ callers: [input], userHid: USER_HID });
        await waitFor(() => expect(latest().gate.blocked).toBe(false));
        const before = latest();

        update({ callers: [input] });
        expect(latest()).toBe(before);
    });

    it("follows a live filter without expressions that changes", async () => {
        const { latest, update } = renderCallers({
            callers: [{ liveFilter: filterOf({ state: { $eq: "open" } }), requestPath: REQUEST_PATH }],
            userHid: USER_HID,
        });
        expect(latest().filter).toEqual(filterOf({ state: { $eq: "open" } }));

        update({ callers: [{ liveFilter: filterOf({ state: { $eq: "done" } }), requestPath: REQUEST_PATH }] });
        expect(latest().liveFilter).toEqual(filterOf({ state: { $eq: "done" } }));
        expect(latest().filter).toEqual(filterOf({ state: { $eq: "done" } }));
    });

    it("logs an `error:` pill whose key nobody publishes with that key", async () => {
        const { latest, log } = renderCallers({
            callers: [{
                viewFilter: filterText({ product: { $eq: "{{context(formValues:/product;error:Pick a product first)}}" } }),
                requestPath: REQUEST_PATH,
                diagnostic: "Planner capacity",
            }],
            userHid: USER_HID,
        });

        await waitFor(() => expect(latest().gate.stalled).toBe(true), { timeout: CONTEXT_WAIT_GRACE_MS + 1500 });
        expect(latest().gate.error).toBe("Pick a product first");
        await waitFor(() => expect(log()).toHaveLength(1));
        expect(log()[0]).toContain("Planner capacity");
        expect(log()[0]).toContain("formValues:/product");
    });
});

describe("useMergedViewFilter, the last sendable filter", () => {
    it("is not ready while it waits for its first value, then gives the resolved filter", async () => {
        const { all, latest, update } = renderCallers({ callers: [{ viewFilter: USER_FILTER, requestPath: REQUEST_PATH }] });

        await settle();
        expect(latest().gate.blocked).toBe(true);
        expect(latest().ready).toBe(false);
        expect(latest().sendableFilter).toBeUndefined();

        update({ userHid: USER_HID });
        await waitFor(() => expect(latest().ready).toBe(true));
        expect(latest().sendableFilter).toEqual(filterOf({ createdBy: { $eq: USER_HID } }));
        // No result ever offers a placeholder to send.
        expect(all().some((result) => JSON.stringify(result.sendableFilter ?? {}).includes("Could not resolve"))).toBe(false);
    });

    it("keeps the last sendable filter while a value is briefly gone and never takes the placeholder", async () => {
        const { all, latest, update } = renderCallers({ callers: [{ viewFilter: USER_FILTER, requestPath: REQUEST_PATH }], userHid: USER_HID });
        await waitFor(() => expect(latest().ready).toBe(true));
        const sent = latest().sendableFilter;

        update({ userHid: undefined });
        await waitFor(() => expect(latest().gate.blocked).toBe(true));
        expect(JSON.stringify(latest().filter)).toContain("Could not resolve");
        expect(latest().ready).toBe(true);
        expect(latest().sendableFilter).toBe(sent);
        expect(all().some((result) => JSON.stringify(result.sendableFilter ?? {}).includes("Could not resolve"))).toBe(false);
    });

    it("follows the filter while the gate is open", async () => {
        const { latest, update } = renderCallers({
            callers: [{ viewFilter: OPEN_FILTER, liveFilter: filterOf({ state: { $eq: "open" } }), requestPath: REQUEST_PATH }],
            userHid: USER_HID,
        });
        await waitFor(() => expect(latest().sendableFilter).toEqual(filterOf({ open: { $eq: true }, state: { $eq: "open" } })));

        update({ callers: [{ viewFilter: OPEN_FILTER, liveFilter: filterOf({ state: { $eq: "done" } }), requestPath: REQUEST_PATH }] });
        await waitFor(() => expect(latest().sendableFilter).toEqual(filterOf({ open: { $eq: true }, state: { $eq: "done" } })));
        expect(latest().sendableFilter).toBe(latest().filter);
    });

    it("is ready without any filter, a request without a filter may be sent", () => {
        const { latest } = renderCallers({ callers: [{ requestPath: REQUEST_PATH }], dataContext: false });

        expect(latest().gate.blocked).toBe(false);
        expect(latest().ready).toBe(true);
        expect(latest().sendableFilter).toBeUndefined();
    });

    it("follows a path that comes later and goes away again, also without any filter", () => {
        const plain = filterOf({ state: { $eq: "open" } });
        const { latest, update } = renderCallers({ callers: [{ liveFilter: plain }], dataContext: false });
        expect(latest().ready).toBe(false);

        update({ callers: [{ liveFilter: plain, requestPath: REQUEST_PATH }] });
        expect(latest().ready).toBe(true);
        expect(latest().sendableFilter).toEqual(plain);

        update({ callers: [{ liveFilter: plain }] });
        expect(latest().ready).toBe(false);
        expect(latest().sendableFilter).toBeUndefined();

        // Nothing to filter at all: only `ready` tells that the caller may send now.
        update({ callers: [{}] });
        expect(latest().ready).toBe(false);
        update({ callers: [{ requestPath: REQUEST_PATH }] });
        expect(latest().ready).toBe(true);
        expect(latest().sendableFilter).toBeUndefined();
    });

    it("keeps nothing without a request path, also while the gate is open and the filter holds a placeholder", async () => {
        const { latest } = renderCallers({
            callers: [{ viewFilter: filterText({ product: { $eq: pill("contentId", "/contentId") } }) }],
            userHid: USER_HID,
        });

        await waitFor(() => expect(JSON.stringify(latest().filter)).toContain("Could not resolve"));
        expect(latest().gate.blocked).toBe(false);
        expect(latest().ready).toBe(false);
        expect(latest().sendableFilter).toBeUndefined();
    });

    it("drops the filter when the path goes away and takes no placeholder when the path comes back while it waits", async () => {
        const { all, latest, update } = renderCallers({ callers: [{ viewFilter: USER_FILTER, requestPath: REQUEST_PATH }], userHid: USER_HID });
        await waitFor(() => expect(latest().ready).toBe(true));

        update({ callers: [{ viewFilter: USER_FILTER }] });
        expect(latest().ready).toBe(false);
        expect(latest().sendableFilter).toBeUndefined();

        // Without a path the gate never waits, so the filter takes the placeholder.
        update({ userHid: undefined });
        await waitFor(() => expect(JSON.stringify(latest().filter)).toContain("Could not resolve"));
        expect(latest().ready).toBe(false);

        update({ callers: [{ viewFilter: USER_FILTER, requestPath: REQUEST_PATH }] });
        await settle();
        expect(latest().gate.blocked).toBe(true);
        expect(latest().ready).toBe(false);
        expect(latest().sendableFilter).toBeUndefined();

        update({ userHid: USER_HID });
        await waitFor(() => expect(latest().ready).toBe(true));
        expect(latest().sendableFilter).toEqual(filterOf({ createdBy: { $eq: USER_HID } }));
        expect(all().some((result) => JSON.stringify(result.sendableFilter ?? {}).includes("Could not resolve"))).toBe(false);
    });
});

describe("useMergedViewFilter with a list of view filter texts", () => {
    const STATE_NEW = filterText({ state: { $eq: "new" } });

    it("puts each text as its own $and branch, next to the placement filter and the live filter", async () => {
        const { latest } = renderCallers({
            callers: [{
                viewFilter: [OPEN_FILTER, STATE_NEW],
                placementFilter: filterText({ site: { $eq: "north" } }),
                liveFilter: filterOf({ priority: { $eq: "high" } }),
                requestPath: REQUEST_PATH,
            }],
            userHid: USER_HID,
        });

        await waitFor(() => expect(latest().baseFilter).toBeDefined());
        expect(latest().baseFilter).toEqual(filterOf({ $and: [{ open: { $eq: true } }, { state: { $eq: "new" } }], site: { $eq: "north" } }));
        expect(latest().filter).toEqual(filterOf({
            $and: [{ open: { $eq: true } }, { state: { $eq: "new" } }],
            site: { $eq: "north" },
            priority: { $eq: "high" },
        }));
    });

    it("never replaces a condition on the same field and never joins two $or groups", async () => {
        const { latest } = renderCallers({
            callers: [{
                viewFilter: [
                    filterText({ state: { $eq: "open" }, $or: [{ owner: { $eq: "anna" } }, { owner: { $eq: "ben" } }] }),
                    filterText({ state: { $eq: "late" }, $or: [{ site: { $eq: "north" } }, { site: { $eq: "south" } }] }),
                ],
                requestPath: REQUEST_PATH,
            }],
            userHid: USER_HID,
        });

        await waitFor(() => expect(latest().filter).toBeDefined());
        expect(latest().filter).toEqual(filterOf({ $and: [
            { state: { $eq: "open" }, $or: [{ owner: { $eq: "anna" } }, { owner: { $eq: "ben" } }] },
            { state: { $eq: "late" }, $or: [{ site: { $eq: "north" } }, { site: { $eq: "south" } }] },
        ] }));
    });

    it("resolves the expressions of every text and waits for a value of any of them", async () => {
        const { latest, update } = renderCallers({
            callers: [{ viewFilter: [USER_FILTER, filterText({ product: { $eq: pill("formValues", "/product") } })], requestPath: REQUEST_PATH }],
            userHid: USER_HID,
            formValues: { _hid: "" },
        });

        await settle();
        expect(latest().gate.blocked).toBe(true);
        expect(latest().gate.waitingFor).toEqual(["formValues:/product"]);

        update({ formValues: { _hid: "", product: PRODUCT_HID } as IValues });
        await waitFor(() => expect(latest().gate.blocked).toBe(false));
        expect(latest().filter).toEqual(filterOf({ $and: [{ createdBy: { $eq: USER_HID } }, { product: { $eq: PRODUCT_HID } }] }));
    });

    it("puts a list of one text as a branch, too", async () => {
        const { latest } = renderCallers({ callers: [{ viewFilter: [OPEN_FILTER], requestPath: REQUEST_PATH }], userHid: USER_HID });

        await waitFor(() => expect(latest().filter).toBeDefined());
        expect(latest().filter).toEqual(filterOf({ $and: [{ open: { $eq: true } }] }));
    });

    it("skips empty entries and texts that are no JSON", async () => {
        const { latest } = renderCallers({
            callers: [{ viewFilter: [undefined, "", "not json", "null", OPEN_FILTER], requestPath: REQUEST_PATH }],
            userHid: USER_HID,
        });

        await waitFor(() => expect(latest().filter).toBeDefined());
        expect(latest().filter).toEqual(filterOf({ $and: [{ open: { $eq: true } }] }));
    });

    it("gives no base filter for a list without a usable text", async () => {
        const { latest } = renderCallers({
            callers: [{ viewFilter: [undefined, "not json", filterText({})], liveFilter: filterOf({ state: { $eq: "open" } }), requestPath: REQUEST_PATH }],
            userHid: USER_HID,
        });

        await waitFor(() => expect(latest().gate.blocked).toBe(false));
        expect(latest().baseFilter).toBeUndefined();
        expect(latest().filter).toEqual(filterOf({ state: { $eq: "open" } }));
    });

    it("needs no data context for a list of only empty texts", () => {
        const { latest } = renderCallers({
            callers: [{ viewFilter: [undefined, "", "null"], liveFilter: filterOf({ state: { $eq: "open" } }), requestPath: REQUEST_PATH }],
            dataContext: false,
        });

        expect(latest().gate.blocked).toBe(false);
        expect(latest().filter).toEqual(filterOf({ state: { $eq: "open" } }));
    });

    it("drops empty values in a branch, and a branch that ends up empty", async () => {
        const { latest } = renderCallers({
            callers: [{
                viewFilter: [
                    filterText({ product: { $eq: "{{context(formValues:/product;defaultValue:)}}" } }),
                    filterText({ state: { $in: ["open", ""] } }),
                ],
                requestPath: REQUEST_PATH,
            }],
            userHid: USER_HID,
            formValues: { _hid: "" },
        });

        await waitFor(() => expect(latest().filter).toBeDefined());
        expect(latest().gate.blocked).toBe(false);
        expect(latest().filter).toEqual(filterOf({ $and: [{ state: { $in: ["open"] } }] }));
    });

    it("follows a changed text of the list", async () => {
        const { latest, update } = renderCallers({ callers: [{ viewFilter: [OPEN_FILTER, STATE_NEW], requestPath: REQUEST_PATH }], userHid: USER_HID });
        await waitFor(() => expect(latest().filter).toEqual(filterOf({ $and: [{ open: { $eq: true } }, { state: { $eq: "new" } }] })));

        update({ callers: [{ viewFilter: [OPEN_FILTER, filterText({ state: { $eq: "done" } })], requestPath: REQUEST_PATH }] });
        await waitFor(() => expect(latest().filter).toEqual(filterOf({ $and: [{ open: { $eq: true } }, { state: { $eq: "done" } }] })));
    });

    it("gives the same result object for a new list with the same texts", async () => {
        const { latest, update } = renderCallers({ callers: [{ viewFilter: [OPEN_FILTER, STATE_NEW], requestPath: REQUEST_PATH }], userHid: USER_HID });
        await waitFor(() => expect(latest().filter).toBeDefined());
        const before = latest();

        update({ callers: [{ viewFilter: [OPEN_FILTER, STATE_NEW], requestPath: REQUEST_PATH }] });
        await settle();
        expect(latest()).toBe(before);
    });
});
