import type { PaletteItem, PaletteSource } from "./types";
import { flattenBySource, mergeSourceItems, type ItemsBySource } from "./mergeSourceItems";

/**
 * @file Locks the per-source merge the command palette uses so instant sources
 * (calculator, navigation) can publish before the debounced record search
 * answers: one slot per source, replaced on every answer, flattened by
 * weight (higher first): an item's own weight, else its source's.
 */

// One shared callback: `toEqual` compares functions by reference.
const noop = (): void => undefined;
const item = (id: string, group = "Records"): PaletteItem => ({ id, label: id, group, execute: noop });

const source = (id: string, weight: number): PaletteSource => ({ id, weight, search: () => [] });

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
    // As the registry hands them out: the highest weight first.
    const sources = [source("calculator", 900), source("apps", 500), source("navigate", 400), source("records", 300)];

    it("orders items by source weight regardless of arrival order", () => {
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

    it("places an item by its own weight among the items of the other sources, keeping ties in source order", () => {
        let map: ItemsBySource = {};
        map = mergeSourceItems(map, "records", [item("Order.1")]);
        map = mergeSourceItems(map, "navigate", [item("Menu.1", "Navigation")]);
        map = mergeSourceItems(map, "apps", [{ ...item("app:low", "Apps"), weight: 250 }, item("app:default", "Apps"), { ...item("app:top", "Apps"), weight: 800 }]);
        map = mergeSourceItems(map, "calculator", [item("calc:result", "Calculator")]);

        expect(flattenBySource(map, sources).map((i) => i.id)).toEqual(["calc:result", "app:top", "app:default", "Menu.1", "Order.1", "app:low"]);
    });

    it("appends items of sources that are no longer registered", () => {
        const map: ItemsBySource = { plugin: [item("plugin:1")], calculator: [item("calc:result", "Calculator")] };
        expect(flattenBySource(map, sources).map((i) => i.id)).toEqual(["calc:result", "plugin:1"]);
    });
});
