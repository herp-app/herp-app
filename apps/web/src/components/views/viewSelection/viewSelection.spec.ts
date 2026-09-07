import { describe, expect, it } from "vitest";
import { createStore } from "jotai";
import {
    applyViewSelectionAtom, closeViewSelectionAtom, selectViewItemAtom, setViewSelectionAtom, startViewSelectionAtom,
    viewSelectedAtom, viewSelectionApplyAtom, viewSelectionAtom,
} from "../ViewContext";

describe("view selection atoms", () => {
    it("single mode swaps the pick and toggles it off again", () => {
        const store = createStore();
        store.set(viewSelectionAtom, { options: { max: 1 }, host: true });

        store.set(selectViewItemAtom, "a");
        store.set(selectViewItemAtom, "b");
        expect(store.get(viewSelectedAtom)).toEqual(["b"]);

        store.set(selectViewItemAtom, "b");
        expect(store.get(viewSelectedAtom)).toEqual([]);
    });

    it("multi mode accumulates and refuses beyond max", () => {
        const store = createStore();
        store.set(viewSelectionAtom, { options: { max: 2 }, host: false });

        store.set(selectViewItemAtom, "a");
        store.set(selectViewItemAtom, "b");
        store.set(selectViewItemAtom, "c");
        expect(store.get(viewSelectedAtom)).toEqual(["a", "b"]);

        // Deselecting stays possible at the limit.
        store.set(selectViewItemAtom, "a");
        expect(store.get(viewSelectedAtom)).toEqual(["b"]);
    });

    it("replaces the selection deduplicated and capped", () => {
        const store = createStore();
        store.set(viewSelectionAtom, { options: { max: 3 }, host: false });
        store.set(setViewSelectionAtom, ["a", "b", "a", "c", "d"]);
        expect(store.get(viewSelectedAtom)).toEqual(["a", "b", "c"]);
    });

    it("starts a user selection empty and closing it leaves selection mode", () => {
        const store = createStore();
        store.set(viewSelectedAtom, ["stale"]);
        store.set(startViewSelectionAtom, undefined);
        expect(store.get(viewSelectedAtom)).toEqual([]);
        expect(store.get(viewSelectionAtom)).toEqual({ options: {}, host: false });

        store.set(selectViewItemAtom, "a");
        store.set(closeViewSelectionAtom);
        expect(store.get(viewSelectedAtom)).toEqual([]);
        expect(store.get(viewSelectionAtom)).toBeUndefined();
    });

    it("applying an entry never toggles it off and hands the selection to the host", () => {
        const store = createStore();
        const applied: string[][] = [];
        store.set(viewSelectionAtom, { options: { max: 1 }, host: true });
        store.set(viewSelectionApplyAtom, () => (hids: string[]) => applied.push(hids));

        store.set(selectViewItemAtom, "a");
        store.set(applyViewSelectionAtom, "a");
        expect(store.get(viewSelectedAtom)).toEqual(["a"]);
        expect(applied).toEqual([["a"]]);

        // Single mode: the applied entry becomes THE pick.
        store.set(applyViewSelectionAtom, "b");
        expect(store.get(viewSelectedAtom)).toEqual(["b"]);
        expect(applied[1]).toEqual(["b"]);
    });

    it("applying in multi mode adds the entry within max", () => {
        const store = createStore();
        const applied: string[][] = [];
        store.set(viewSelectionAtom, { options: { max: 2 }, host: true });
        store.set(viewSelectionApplyAtom, () => (hids: string[]) => applied.push(hids));
        store.set(setViewSelectionAtom, ["a"]);

        store.set(applyViewSelectionAtom, "b");
        expect(store.get(viewSelectedAtom)).toEqual(["a", "b"]);
        store.set(applyViewSelectionAtom, "c");
        expect(store.get(viewSelectedAtom)).toEqual(["a", "b"]);
        expect(applied).toEqual([["a", "b"], ["a", "b"]]);
    });

    it("a host selection only resets on close", () => {
        const store = createStore();
        store.set(viewSelectionAtom, { options: { max: 1 }, host: true });
        store.set(selectViewItemAtom, "a");
        store.set(closeViewSelectionAtom);
        expect(store.get(viewSelectedAtom)).toEqual([]);
        expect(store.get(viewSelectionAtom)).toEqual({ options: { max: 1 }, host: true });
    });
});
