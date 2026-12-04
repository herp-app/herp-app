import { afterEach, describe, expect, it } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { useHeldRecords } from "./useHeldRecords";

/**
 * @file Tests the hook that keeps the last records while new keys load. A new filter, q or window
 * empties the window query and the paged list until the answers come. The hook gives the last
 * records that were not loading while isLoading is true, also when some chunks already answered.
 * While nothing is held (first load, first load after a reset) the chunks show as they come. The new answer replaces them. A new reset key (the request path) drops the hold, also when the
 * old key comes back. Records that loaded empty are held as empty. The result keeps its identity
 * while the items stay the same.
 */

interface IRecord {
    _hid: string;
}

interface IProps {
    records: Array<IRecord>;
    isLoading: boolean;
    resetKey?: string;
}

const A1: IRecord = { _hid: "Content__shop__orders.a1" };
const A2: IRecord = { _hid: "Content__shop__orders.a2" };
const B1: IRecord = { _hid: "Content__shop__orders.b1" };
const PATH = "content/shop/orders";
const OTHER_PATH = "content/shop/invoices";

function renderHeld(initial: IProps) {
    return renderHook((props: IProps) => useHeldRecords(props.records, props.isLoading, props.resetKey), { initialProps: initial });
}

afterEach(() => {
    cleanup();
});

describe("useHeldRecords", () => {

    it("gives the records as they are while nothing was loaded before", () => {
        const loading: Array<IRecord> = [];
        const { result } = renderHeld({ records: loading, isLoading: true, resetKey: PATH });
        expect(result.current).toBe(loading);
    });

    it("gives the chunks as they come on the first load", () => {
        const { result, rerender } = renderHeld({ records: [], isLoading: true, resetKey: PATH });
        const partial = [B1];
        rerender({ records: partial, isLoading: true, resetKey: PATH });
        expect(result.current).toBe(partial);
    });

    it("gives the chunks as they come on the first load after a reset", () => {
        const { result, rerender } = renderHeld({ records: [A1, A2], isLoading: false, resetKey: PATH });
        rerender({ records: [], isLoading: true, resetKey: OTHER_PATH });
        const partial = [B1];
        rerender({ records: partial, isLoading: true, resetKey: OTHER_PATH });
        expect(result.current).toBe(partial);
    });

    it("gives the records as they are while they are not loading", () => {
        const loaded = [A1, A2];
        const { result } = renderHeld({ records: loaded, isLoading: false, resetKey: PATH });
        expect(result.current).toBe(loaded);
    });

    it("keeps the last loaded records while a new q empties the list", () => {
        const loaded = [A1, A2];
        const { result, rerender } = renderHeld({ records: loaded, isLoading: false, resetKey: PATH });
        rerender({ records: [], isLoading: true, resetKey: PATH });
        expect(result.current).toBe(loaded);
    });

    it("keeps the last loaded records while only some chunks have answered", () => {
        const loaded = [A1, A2];
        const { result, rerender } = renderHeld({ records: loaded, isLoading: false, resetKey: PATH });
        rerender({ records: [B1], isLoading: true, resetKey: PATH });
        expect(result.current).toBe(loaded);
    });

    it("gives the new records when the answer comes", () => {
        const fresh = [B1];
        const { result, rerender } = renderHeld({ records: [A1, A2], isLoading: false, resetKey: PATH });
        rerender({ records: [], isLoading: true, resetKey: PATH });
        rerender({ records: fresh, isLoading: false, resetKey: PATH });
        expect(result.current).toBe(fresh);
        // The next load holds the new records, not the first ones.
        rerender({ records: [], isLoading: true, resetKey: PATH });
        expect(result.current).toBe(fresh);
    });

    it("holds an empty answer as empty", () => {
        const { result, rerender } = renderHeld({ records: [A1, A2], isLoading: false, resetKey: PATH });
        rerender({ records: [], isLoading: false, resetKey: PATH });
        rerender({ records: [], isLoading: true, resetKey: PATH });
        expect(result.current).toEqual([]);
    });

    it("drops the hold when the reset key changes", () => {
        const { result, rerender } = renderHeld({ records: [A1, A2], isLoading: false, resetKey: PATH });
        const loading: Array<IRecord> = [];
        rerender({ records: loading, isLoading: true, resetKey: OTHER_PATH });
        expect(result.current).toBe(loading);
    });

    it("drops the hold also when no reset key comes after a reset key", () => {
        const { result, rerender } = renderHeld({ records: [A1, A2], isLoading: false, resetKey: PATH });
        const loading: Array<IRecord> = [];
        rerender({ records: loading, isLoading: true, resetKey: undefined });
        expect(result.current).toBe(loading);
    });

    it("holds records without a reset key as long as no key comes", () => {
        const loaded = [A1];
        const { result, rerender } = renderHeld({ records: loaded, isLoading: false });
        rerender({ records: [], isLoading: true });
        expect(result.current).toBe(loaded);
    });

    it("does not bring the old records back when the old reset key comes back", () => {
        const { result, rerender } = renderHeld({ records: [A1, A2], isLoading: false, resetKey: PATH });
        rerender({ records: [], isLoading: true, resetKey: OTHER_PATH });
        rerender({ records: [], isLoading: true, resetKey: PATH });
        expect(result.current).toEqual([]);
    });

    it("holds the records of the new key after a reset", () => {
        const fresh = [B1];
        const { result, rerender } = renderHeld({ records: [A1, A2], isLoading: false, resetKey: PATH });
        rerender({ records: [], isLoading: true, resetKey: OTHER_PATH });
        rerender({ records: fresh, isLoading: false, resetKey: OTHER_PATH });
        rerender({ records: [], isLoading: true, resetKey: OTHER_PATH });
        expect(result.current).toBe(fresh);
    });

    it("keeps its identity while the items stay the same", () => {
        const loaded = [A1, A2];
        const { result, rerender } = renderHeld({ records: loaded, isLoading: false, resetKey: PATH });
        rerender({ records: [A1, A2], isLoading: false, resetKey: PATH });
        expect(result.current).toBe(loaded);
        rerender({ records: [], isLoading: true, resetKey: PATH });
        rerender({ records: [], isLoading: true, resetKey: PATH });
        expect(result.current).toBe(loaded);
        // The same items as an answer keep the identity as well.
        rerender({ records: [A1, A2], isLoading: false, resetKey: PATH });
        expect(result.current).toBe(loaded);
    });

    it("gives a new list when the items change", () => {
        const { result, rerender } = renderHeld({ records: [A1, A2], isLoading: false, resetKey: PATH });
        const changed = [A2, A1];
        rerender({ records: changed, isLoading: false, resetKey: PATH });
        expect(result.current).toBe(changed);
    });
});
