import type { IEventLog } from "herp-types";
import type { IEntityArrivalOptions } from "./useEntityArrival";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";

/**
 * @file Tests the hook that loads a list again when records of its entity arrive, change or go
 * away, without the view provider around it. A create or a delete waits a random time between 1
 * and 3 seconds, and a burst loads once. An update or a delete of a record the caller shows loads
 * at once. An update of another record loads only with `refetchOnUpdate` or a fixed filter. A
 * caller that cannot load or is blocked loads nothing. A new path, also the same entity in another
 * bundle, no path or an unmount drops a running wait. A hid that is no text is never a shown record.
 * The hook works several times in one view, one time per path, like a calendar with several sources.
 * It also works twice in one component. With `onceForShown` (planner, calendar) an update of a shown
 * record loads at once only, not again after the wait.
 * The socket is a fake, but the real useSystemEvents matches the source and the action.
 */

// A fake socket. Every "log" listener of the /events namespace gets the events the test emits.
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

const { default: useEntityArrival } = await import("./useEntityArrival");

// The bounds the user agreed to. They are kept here too, so a wrong export does not move the tests with it.
const MIN_MS = 1000;
const MAX_MS = 3000;

const ORDERS = "content/shop/orders";
const CAPACITIES = "content/shop/capacities";
const hidOf = (n: number, entity = "orders") => `Content__shop__${entity}.65f0000000000000000000${n.toString(16).padStart(2, "0")}`;

function contentEvent(action: "create" | "update" | "delete", hid: string, entity = "orders", bundle = "shop"): IEventLog {
    return {
        source: ["content", bundle, entity, hid],
        action,
        name: `content:${action}`,
        payload: { content: hid },
    } as unknown as IEventLog;
}

function emit(...events: IEventLog[]) {
    act(() => {
        events.forEach((event) => socket.forEach((listener) => {
            if (listener.type === "log" && listener.namespace === "/events") listener.callback(event);
        }));
    });
}

/** Moves the fake clock on. */
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

type Source = { path?: string; options?: IEntityArrivalOptions; onLoad?: () => void };

function Arrival({ path, options, onLoad }: { path?: string; options?: IEntityArrivalOptions; onLoad: () => void }) {
    useEntityArrival(path, onLoad, options);
    return null;
}

type Call = { path?: string; options?: IEntityArrivalOptions; onLoad: () => void };

/** Calls the hook twice in one component, like a calendar with two sources. */
function Twice({ first, second }: { first: Call; second: Call }) {
    useEntityArrival(first.path, first.onLoad, first.options);
    useEntityArrival(second.path, second.onLoad, second.options);
    return null;
}

/** Renders one hook call per source in one component tree and counts the loads of each. */
function renderArrival(...sources: Source[]) {
    const loads = sources.map(() => 0);
    const tree = (list: Source[]) => (
        <>
            {list.map((source, index) => (
                <Arrival key={index} path={source.path} options={source.options} onLoad={source.onLoad ?? (() => { loads[index] += 1; })} />
            ))}
        </>
    );
    const rendered = render(tree(sources));
    return {
        loads,
        update: (...next: Source[]) => act(() => { rendered.rerender(tree(next)); }),
        unmount: rendered.unmount,
    };
}

const showing = (...hids: string[]) => (hid: string): boolean => hids.includes(hid);

beforeEach(() => {
    socket.clear();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("useEntityArrival", () => {
    it("loads once, as long after a create as the random source says", async () => {
        // Half of the span is 2000 ms.
        vi.spyOn(Math, "random").mockReturnValue(0.5);
        const { loads } = renderArrival({ path: ORDERS });

        emit(contentEvent("create", hidOf(1)));
        await advance(1999);
        expect(loads).toEqual([0]);
        await advance(1);
        expect(loads).toEqual([1]);
        await advance(MAX_MS);
        expect(loads).toEqual([1]);
    });

    it("waits at least 1 second and at most 3 seconds", async () => {
        vi.spyOn(Math, "random").mockReturnValue(0);
        const { loads } = renderArrival({ path: ORDERS });
        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        expect(loads).toEqual([0]);
        await advance(1);
        expect(loads).toEqual([1]);

        vi.spyOn(Math, "random").mockReturnValue(1);
        emit(contentEvent("create", hidOf(2)));
        await advance(MAX_MS - 1);
        expect(loads).toEqual([1]);
        await advance(1);
        expect(loads).toEqual([2]);
    });

    it("loads once for a burst of creates and deletes, and again for a later create", async () => {
        const { loads } = renderArrival({ path: ORDERS });

        emit(contentEvent("create", hidOf(1)), contentEvent("delete", hidOf(2)), contentEvent("create", hidOf(3)));
        await advance(MAX_MS);
        await advance(MAX_MS);
        expect(loads).toEqual([1]);

        emit(contentEvent("create", hidOf(4)));
        await advance(MAX_MS);
        expect(loads).toEqual([2]);
    });

    it("hears only its own entity in its own bundle", async () => {
        const { loads } = renderArrival({ path: ORDERS });

        emit(
            contentEvent("create", hidOf(1, "customers"), "customers"),
            contentEvent("delete", hidOf(2, "customers"), "customers"),
            contentEvent("create", hidOf(3), "orders", "otherShop"),
        );
        await advance(MAX_MS);
        expect(loads).toEqual([0]);
    });

    it("loads after the wait when a record it does not show is deleted", async () => {
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord: showing(hidOf(2)) } });

        emit(contentEvent("delete", hidOf(1)));
        await advance(MIN_MS - 1);
        expect(loads).toEqual([0]);
        await advance(MAX_MS - MIN_MS + 1);
        expect(loads).toEqual([1]);
    });

    it("loads at once, and only once, when a record it shows is updated or deleted", async () => {
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord: showing(hidOf(2)) } });

        emit(contentEvent("update", hidOf(2)));
        await advance(0);
        expect(loads).toEqual([1]);
        emit(contentEvent("delete", hidOf(2)));
        await advance(0);
        expect(loads).toEqual([2]);
        await advance(MAX_MS);
        expect(loads).toEqual([2]);
    });

    it("asks only for a hid that is a text if the caller shows it", async () => {
        const showsRecord = vi.fn(() => true);
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord } });

        emit({ ...contentEvent("update", hidOf(1)), payload: undefined } as unknown as IEventLog);
        await advance(MAX_MS);
        expect(showsRecord).not.toHaveBeenCalled();
        expect(loads).toEqual([0]);
    });

    it("loads nothing on an update of a record it does not show", async () => {
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord: showing(hidOf(2)) } });

        emit(contentEvent("update", hidOf(1)));
        await advance(MAX_MS);
        expect(loads).toEqual([0]);
    });

    it("with refetchOnUpdate loads after the wait on any update, and at once as well for a record it shows", async () => {
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord: showing(hidOf(2)), refetchOnUpdate: true } });

        emit(contentEvent("update", hidOf(1)));
        await advance(MIN_MS - 1);
        expect(loads).toEqual([0]);
        await advance(MAX_MS - MIN_MS + 1);
        expect(loads).toEqual([1]);

        emit(contentEvent("update", hidOf(2)));
        await advance(0);
        expect(loads).toEqual([2]);
        await advance(MAX_MS);
        expect(loads).toEqual([3]);
    });

    it("with a fixed filter loads after the wait on an update of a record it does not show, and once at once for a record it shows", async () => {
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord: showing(hidOf(2)), hasFixedFilter: true } });

        emit(contentEvent("update", hidOf(1)));
        await advance(MIN_MS - 1);
        expect(loads).toEqual([0]);
        await advance(MAX_MS - MIN_MS + 1);
        expect(loads).toEqual([1]);

        emit(contentEvent("update", hidOf(2)));
        await advance(0);
        expect(loads).toEqual([2]);
        await advance(MAX_MS);
        expect(loads).toEqual([2]);
    });

    it("with refetchOnUpdate and onceForShown loads an update of a record it shows at once only", async () => {
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord: showing(hidOf(2)), refetchOnUpdate: true, onceForShown: true } });

        emit(contentEvent("update", hidOf(2)));
        await advance(0);
        expect(loads).toEqual([1]);
        await advance(MAX_MS);
        await advance(MAX_MS);
        expect(loads).toEqual([1]);
    });

    it("with refetchOnUpdate and onceForShown still loads after the wait on an update of a record it does not show", async () => {
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord: showing(hidOf(2)), refetchOnUpdate: true, onceForShown: true } });

        emit(contentEvent("update", hidOf(1)));
        await advance(MIN_MS - 1);
        expect(loads).toEqual([0]);
        await advance(MAX_MS - MIN_MS + 1);
        expect(loads).toEqual([1]);
    });

    it("with onceForShown still loads after the wait on a create, also of a hid it shows", async () => {
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord: showing(hidOf(2)), refetchOnUpdate: true, onceForShown: true } });

        emit(contentEvent("create", hidOf(2)));
        await advance(MIN_MS - 1);
        expect(loads).toEqual([0]);
        await advance(MAX_MS - MIN_MS + 1);
        expect(loads).toEqual([1]);
    });

    it("with onceForShown loads a delete of a record it shows at once only", async () => {
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord: showing(hidOf(2)), refetchOnUpdate: true, onceForShown: true } });

        emit(contentEvent("delete", hidOf(2)));
        await advance(0);
        expect(loads).toEqual([1]);
        await advance(MAX_MS);
        expect(loads).toEqual([1]);
    });

    it("with a fixed filter and onceForShown loads a shown record at once only and another record after the wait", async () => {
        const { loads } = renderArrival({ path: ORDERS, options: { showsRecord: showing(hidOf(2)), hasFixedFilter: true, onceForShown: true } });

        emit(contentEvent("update", hidOf(2)));
        await advance(0);
        expect(loads).toEqual([1]);
        await advance(MAX_MS);
        expect(loads).toEqual([1]);

        emit(contentEvent("update", hidOf(1)));
        await advance(MAX_MS);
        expect(loads).toEqual([2]);
    });

    it("starts no wait while it cannot load", async () => {
        const { loads, update } = renderArrival({ path: ORDERS, options: { canLoad: false } });

        emit(contentEvent("create", hidOf(1)));
        await advance(MAX_MS);
        expect(loads).toEqual([0]);

        update({ path: ORDERS, options: { canLoad: true } });
        await advance(MAX_MS);
        expect(loads).toEqual([0]);
    });

    it("loads nothing when it is blocked at the end of the wait", async () => {
        const { loads, update } = renderArrival({ path: ORDERS });

        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        update({ path: ORDERS, options: { blocked: true } });
        await advance(MAX_MS);
        expect(loads).toEqual([0]);
    });

    it("loads when it is no longer blocked at the end of the wait", async () => {
        const { loads, update } = renderArrival({ path: ORDERS, options: { blocked: true } });

        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        update({ path: ORDERS, options: { blocked: false } });
        await advance(MAX_MS);
        expect(loads).toEqual([1]);
    });

    it("hears nothing without a path", async () => {
        const { loads } = renderArrival({});

        // A hook without a path listens to an empty bundle. This event fits it anyway.
        emit({ ...contentEvent("create", hidOf(1)), source: ["content", "", "", hidOf(1)] } as IEventLog);
        await advance(MAX_MS);
        expect(loads).toEqual([0]);
    });

    it("starts no wait for an event while it cannot load, also when it can load before the wait would end", async () => {
        const { loads, update } = renderArrival({ path: ORDERS, options: { canLoad: false } });

        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        update({ path: ORDERS, options: { canLoad: true } });
        await advance(MAX_MS);
        expect(loads).toEqual([0]);
    });

    it("loads nothing when it cannot load any more at the end of the wait", async () => {
        const { loads, update } = renderArrival({ path: ORDERS });

        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        update({ path: ORDERS, options: { canLoad: false } });
        await advance(MAX_MS);
        expect(loads).toEqual([0]);
    });

    it("drops a running wait when the path changes, and the new path still loads on its own events", async () => {
        const orders = vi.fn();
        const capacities = vi.fn();
        const { update } = renderArrival({ path: ORDERS, onLoad: orders });

        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        update({ path: CAPACITIES, onLoad: capacities });
        await advance(MAX_MS);
        expect(orders).not.toHaveBeenCalled();
        expect(capacities).not.toHaveBeenCalled();

        emit(contentEvent("create", hidOf(2, "capacities"), "capacities"));
        await advance(MAX_MS);
        expect(orders).not.toHaveBeenCalled();
        expect(capacities).toHaveBeenCalledTimes(1);
    });

    it("drops a running wait when the path switches to the same entity in another bundle", async () => {
        const shop = vi.fn();
        const otherShop = vi.fn();
        const { update } = renderArrival({ path: ORDERS, onLoad: shop });

        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        update({ path: "content/otherShop/orders", onLoad: otherShop });
        await advance(MAX_MS);
        expect(shop).not.toHaveBeenCalled();
        expect(otherShop).not.toHaveBeenCalled();

        emit(contentEvent("create", hidOf(2), "orders", "otherShop"));
        await advance(MAX_MS);
        expect(shop).not.toHaveBeenCalled();
        expect(otherShop).toHaveBeenCalledTimes(1);
    });

    it("drops a running wait when the path goes away", async () => {
        const { loads, update } = renderArrival({ path: ORDERS });

        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        update({});
        await advance(MAX_MS);
        expect(loads).toEqual([0]);
    });

    it("loads nothing after an unmount", async () => {
        const { loads, unmount } = renderArrival({ path: ORDERS });

        emit(contentEvent("create", hidOf(1)));
        unmount();
        await advance(MAX_MS);
        expect(loads).toEqual([0]);
    });

    it("works several times in one view, each time for its own path", async () => {
        const { loads } = renderArrival({ path: ORDERS }, { path: CAPACITIES });

        emit(contentEvent("create", hidOf(1)));
        await advance(MAX_MS);
        expect(loads).toEqual([1, 0]);

        emit(contentEvent("delete", hidOf(1, "capacities"), "capacities"));
        await advance(MAX_MS);
        expect(loads).toEqual([1, 1]);

        // A running wait of one path does not swallow the event of the other path.
        emit(contentEvent("create", hidOf(2)), contentEvent("create", hidOf(2, "capacities"), "capacities"));
        await advance(MAX_MS);
        expect(loads).toEqual([2, 2]);
    });

    it("works twice in one component, each call for its own path", async () => {
        const orders = vi.fn();
        const capacities = vi.fn();
        render(<Twice
            first={{ path: ORDERS, onLoad: orders, options: { showsRecord: showing(hidOf(9)) } }}
            second={{ path: CAPACITIES, onLoad: capacities }}
        />);

        // The row of one call does not load the other call.
        emit(contentEvent("update", hidOf(9)));
        await advance(MAX_MS);
        expect(orders).toHaveBeenCalledTimes(1);
        expect(capacities).not.toHaveBeenCalled();

        emit(contentEvent("create", hidOf(1)));
        await advance(MAX_MS);
        expect(orders).toHaveBeenCalledTimes(2);
        expect(capacities).not.toHaveBeenCalled();

        emit(contentEvent("delete", hidOf(1, "capacities"), "capacities"));
        await advance(MAX_MS);
        expect(orders).toHaveBeenCalledTimes(2);
        expect(capacities).toHaveBeenCalledTimes(1);

        // A running wait of one call does not swallow the event of the other call.
        emit(contentEvent("create", hidOf(2)), contentEvent("create", hidOf(2, "capacities"), "capacities"));
        await advance(MAX_MS);
        expect(orders).toHaveBeenCalledTimes(3);
        expect(capacities).toHaveBeenCalledTimes(2);
    });

    it("calls the callback of the latest render when the wait ends", async () => {
        const first = vi.fn();
        const second = vi.fn();
        const { update } = renderArrival({ path: ORDERS, onLoad: first });

        emit(contentEvent("create", hidOf(1)));
        await advance(MIN_MS - 1);
        update({ path: ORDERS, onLoad: second });
        await advance(MAX_MS);
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });
});
