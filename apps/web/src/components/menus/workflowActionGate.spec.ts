import { describe, expect, it } from "vitest";
import { gateSatisfied } from "./workflowActionGate";

/**
 * @file Tests of the entity gate of a workflow menu button. A gate needs a content hid of its
 * bundle and entity. Without a gate the button always passes.
 */

describe("workflowActionGate", () => {
    it("fails a gate for a record id that is no content hid", () => {
        const gate = { bundle: "sales", entity: "orders" };
        expect(gateSatisfied(gate, "Workflow.62fdfc4ef03c9f6631ad5b8f")).toBe(false);
        expect(gateSatisfied(gate, "")).toBe(false);
    });

    it("passes without a gate — with or without a record", () => {
        expect(gateSatisfied(undefined, undefined)).toBe(true);
        expect(gateSatisfied({}, "Content__sales__orders.1")).toBe(true);
    });

    it("requires a matching record when gated", () => {
        const gate = { bundle: "sales", entity: "orders" };
        expect(gateSatisfied(gate, "Content__sales__orders.62fdfc4ef03c9f6631ad5b8f")).toBe(true);
        expect(gateSatisfied(gate, "Content__sales__inquiries.62fdfc4ef03c9f6631ad5b8f")).toBe(false);
        expect(gateSatisfied(gate, undefined)).toBe(false);
    });

    it("supports partial gates (entity only)", () => {
        expect(gateSatisfied({ entity: "orders" }, "Content__his__orders.1")).toBe(true);
        expect(gateSatisfied({ entity: "orders" }, "Content__his__products.1")).toBe(false);
    });
});
