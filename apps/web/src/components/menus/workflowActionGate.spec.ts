import { describe, expect, it } from "vitest";
import { gateSatisfied, parseContentHid } from "./workflowActionGate";

describe("workflowActionGate", () => {
    it("parses content hids into bundle/entity names", () => {
        expect(parseContentHid("Content__sales__orders.62fdfc4ef03c9f6631ad5b8f"))
            .toEqual({ bundle: "sales", entity: "orders" });
        expect(parseContentHid("Workflow.62fdfc4ef03c9f6631ad5b8f")).toBeUndefined();
        expect(parseContentHid(undefined)).toBeUndefined();
        expect(parseContentHid("")).toBeUndefined();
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
