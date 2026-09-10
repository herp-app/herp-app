import type { PaletteItem, PaletteSource } from "./types";
import { flattenBySource, mergeSourceItems, type ItemsBySource } from "./mergeSourceItems";

/**
 * Locks the per-source merge the command palette uses so instant sources
 * (calculator, navigation) can publish before the debounced record search
 * answers: one slot per source, replaced on every answer, flattened by
 * source priority.
 */

// One shared callback: `toEqual` compares functions by reference.
const noop = (): void => undefined;
const item = (id: string, group = "Records"): PaletteItem => ({ id, label: id, group, execute: noop });

const source = (id: string, priority: number): PaletteSource => ({ id, priority, search: () => [] });

describe("mergeSourceItems", () => {
    it("adds a source's items to an empty map", () => {
        const merged = mergeSourceItems({}, "calculator", [item("calc:result")]);
        expect(merged).toEqual({ calculator: [item("calc:result")] });
    });

    it("replaces the previous items of the same source instead of duplicating them", () => {
        const prev: ItemsBySource = { records: [item("Order.1"), item("Order.2")], calculator: [item("calc:result")] };
        const merged = mergeSourceItems(prev, "records", [item("Order.3")]);
        expect(merged.records).toEqual([item("Order.3")]);
        expect(merged.calculator).toBe(prev.calculator);
    });

    it("drops the slot when a source answers with no items", () => {
        const prev: ItemsBySource = { records: [item("Order.1")], calculator: [item("calc:result")] };
        const merged = mergeSourceItems(prev, "records", []);
        expect(merged).toEqual({ calculator: [item("calc:result")] });
    });

    it("returns the same map when an unknown source answers with no items", () => {
        const prev: ItemsBySource = { calculator: [item("calc:result")] };
        expect(mergeSourceItems(prev, "records", [])).toBe(prev);
    });

    it("does not mutate the previous map", () => {
        const prev: ItemsBySource = { records: [item("Order.1")] };
        mergeSourceItems(prev, "records", [item("Order.2")]);
        mergeSourceItems(prev, "records", []);
        expect(prev).toEqual({ records: [item("Order.1")] });
    });
});

describe("flattenBySource", () => {
    const sources = [source("calculator", 5), source("navigate", 10), source("records", 20)];

    it("orders items by source priority regardless of arrival order", () => {
        let map: ItemsBySource = {};
        map = mergeSourceItems(map, "records", [item("Order.1")]);
        map = mergeSourceItems(map, "calculator", [item("calc:result", "Calculator")]);
        map = mergeSourceItems(map, "navigate", [item("Menu.1", "Navigation")]);
        expect(flattenBySource(map, sources).map((i) => i.id)).toEqual(["calc:result", "Menu.1", "Order.1"]);
    });

    it("keeps a source's own item order and skips sources without items", () => {
        const map: ItemsBySource = { records: [item("Order.2"), item("Order.1")] };
        expect(flattenBySource(map, sources).map((i) => i.id)).toEqual(["Order.2", "Order.1"]);
    });

    it("appends items of sources that are no longer registered", () => {
        const map: ItemsBySource = { plugin: [item("plugin:1")], calculator: [item("calc:result", "Calculator")] };
        expect(flattenBySource(map, sources).map((i) => i.id)).toEqual(["calc:result", "plugin:1"]);
    });
});
