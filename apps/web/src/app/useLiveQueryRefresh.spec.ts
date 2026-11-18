import { CONFIG_TYPES, type IEventLog } from "herp-types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import useLiveQueryRefresh, { configFamiliesOf, contentQueryKeyOf } from "./useLiveQueryRefresh";

/**
 * @file Unit tests of the live refresh: a content event's hid maps to the key prefix
 * `useContentById` caches the record under, anything else maps to nothing; a config event refetches
 * the query families of exactly its type's CONFIG_TYPES row, pinned here against the lists the hook
 * once spelled out by hand, in that order, and only for a create, update or delete. A bundle event
 * refetches the bundle list, because the web turns bundle hids into names with it. An `app:state`
 * event refreshes the queries of the app it names through `refreshAppQueries`.
 */

type LogListener = (event: IEventLog) => void;

interface IRefetchFilters {
    predicate?: (query: { queryKey: ReadonlyArray<unknown> }) => boolean;
    queryKey?: ReadonlyArray<unknown>;
    exact?: boolean;
}

const socket = vi.hoisted(() => {
    const listeners = new Set<LogListener>();
    return {
        listeners,
        on: (_type: string, listener: LogListener) => { listeners.add(listener); },
        off: (_type: string, listener: LogListener) => { listeners.delete(listener); },
    };
});
const refetchQueries = vi.hoisted(() => vi.fn<(filters: IRefetchFilters) => void>());
vi.mock("../utils/socket/useSocketConnection", () => ({ default: () => [socket] }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ refetchQueries }) }));
const refreshAppQueries = vi.hoisted(() => vi.fn<(appId: string) => Promise<void>>(async () => undefined));
vi.mock("../sections/admin/apps/shared/appQueries", () => ({ refreshAppQueries }));

const FIELD_CONSUMERS = ["/entities", "/fields", "/forms", "/displays", "/views"];

/** The types that refetch anything; every other row of the table refetches nothing. */
const REFETCHING: Record<string, ReadonlyArray<string>> = {
    bundle: ["/bundles"],
    display: ["/displays"],
    view: ["/views"],
    form: ["/forms"],
    layout: ["/layouts"],
    dashboard: ["/dashboards"],
    persona: ["/personas"],
    entity: FIELD_CONSUMERS,
    field: FIELD_CONSUMERS,
    app: ["/fieldWidgets/types"],
};

describe("contentQueryKeyOf", () => {
    it("is the record's query key from the hid the event names", () => {
        expect(contentQueryKeyOf("Content__masterdata__productVariant.6ad1f91a263e2425334ab833"))
            .toEqual(["/content/masterdata/productVariant/Content__masterdata__productVariant.6ad1f91a263e2425334ab833"]);
    });

    it("is nothing without a content hid", () => {
        expect(contentQueryKeyOf(undefined)).toBeUndefined();
        expect(contentQueryKeyOf("")).toBeUndefined();
        expect(contentQueryKeyOf("Workflow.6ad1f91a263e2425334ab833")).toBeUndefined();
    });
});

describe("configFamiliesOf", () => {
    it.each(CONFIG_TYPES.map((row) => row.type))("reads the row of %s", (type) => {
        expect(configFamiliesOf([type, "masterdata", "a"])).toEqual(REFETCHING[type] ?? []);
    });

    it("pins only types the table has", () => {
        expect(CONFIG_TYPES.map((row) => row.type)).toEqual(expect.arrayContaining(Object.keys(REFETCHING)));
    });

    it("names the rows that stay out on purpose", () => {
        expect(configFamiliesOf(["layoutEmbedded", "masterdata", "a"])).toEqual([]);
        expect(configFamiliesOf(["menu", "masterdata", "a"])).toEqual([]);
        expect(configFamiliesOf(["timeline", "masterdata", "a"])).toEqual([]);
    });

    it("is nothing for a source that names no config type", () => {
        expect(configFamiliesOf(["content"])).toEqual([]);
        expect(configFamiliesOf(["constructor"])).toEqual([]);
        expect(configFamiliesOf([])).toEqual([]);
        expect(configFamiliesOf(undefined)).toEqual([]);
    });

    it("reads the type from the first element only", () => {
        expect(configFamiliesOf(["app", "App.6ad1f91a263e2425334ab833"])).toEqual(["/fieldWidgets/types"]);
        expect(configFamiliesOf(["bundle", "form"])).toEqual(["/bundles"]);
        expect(configFamiliesOf(["bundle", "ordermanagement", "Bundle.6179165c20b32aa362bfba11"])).toEqual(["/bundles"]);
    });
});

describe("useLiveQueryRefresh", () => {
    const CACHED = [
        "/entities", "/fields/Field__string.1", "/forms/Form.1", "/displays", "/displays/Display.1", "/displaysOther",
        "/views/View.1", "/layouts", "/layouts/embedded/LayoutEmbedded.1", "/fieldWidgets", "/fieldWidgets/types",
        "/bundles",
    ];

    function deliver(source: string[], action: string, payload?: IEventLog["payload"]): void {
        const event: IEventLog = { _hid: "EventLog.1", type: "eventLog", name: `${source[0]}:${action}`, action, source, payload, createdAt: new Date() };
        socket.listeners.forEach((listener) => listener(event));
    }

    /** The cached keys each refetch of a delivered event reaches, one entry per refetch. */
    function refetchedBy(source: string[], action: string): string[][] {
        refetchQueries.mockClear();
        deliver(source, action);
        return refetchQueries.mock.calls.map(([filters]) => CACHED.filter((key) => filters.predicate?.({ queryKey: [key] })));
    }

    beforeEach(() => {
        refetchQueries.mockClear();
        renderHook(() => useLiveQueryRefresh());
    });

    it("refetches a family's list and per-object queries and nothing else", () => {
        expect(refetchedBy(["display", "masterdata", "a"], "update")).toEqual([["/displays", "/displays/Display.1"]]);
        expect(refetchedBy(["layout", "masterdata", "a"], "update")).toEqual([["/layouts", "/layouts/embedded/LayoutEmbedded.1"]]);
        expect(refetchedBy(["app", "App.1"], "update")).toEqual([["/fieldWidgets/types"]]);
    });

    it.each(["create", "update", "delete"])("refetches the bundle list on a bundle %s", (action) => {
        expect(refetchedBy(["bundle", "ordermanagement", "Bundle.6179165c20b32aa362bfba11"], action)).toEqual([["/bundles"]]);
    });

    it.each(["create", "update", "delete"])("refetches the families of a field %s in the table's order", (action) => {
        expect(refetchedBy(["field", "masterdata", "a"], action)).toEqual([
            ["/entities"], ["/fields/Field__string.1"], ["/forms/Form.1"], ["/displays", "/displays/Display.1"], ["/views/View.1"],
        ]);
    });

    it("refetches no layout on an embedded layout's event", () => {
        expect(refetchedBy(["layoutEmbedded", "masterdata", "a"], "update")).toEqual([]);
    });

    it("ignores any other action", () => {
        expect(refetchedBy(["timeline", "masterdata", "a"], "refresh")).toEqual([]);
        expect(refetchedBy(["display", "masterdata", "a"], "refresh")).toEqual([]);
    });

    it("refreshes the app queries of the app an app:state event names, and nothing on app:update", () => {
        refreshAppQueries.mockClear();
        deliver(["app", "App.6ad1f91a263e2425334ab833"], "state", { content: "App.6ad1f91a263e2425334ab833" });
        deliver(["app", "App.6ad1f91a263e2425334ab833"], "update", { content: "App.6ad1f91a263e2425334ab833" });
        deliver(["app", "App.6ad1f91a263e2425334ab834"], "state");

        expect(refreshAppQueries.mock.calls).toEqual([["App.6ad1f91a263e2425334ab833"]]);
    });

    it("refetches only a record's queries on its content update", () => {
        const hid = "Content__masterdata__productVariant.6ad1f91a263e2425334ab833";
        deliver(["content"], "update", { content: hid });
        expect(refetchQueries.mock.calls).toEqual([[{ queryKey: [`/content/masterdata/productVariant/${hid}`], exact: false }]]);
    });
});
