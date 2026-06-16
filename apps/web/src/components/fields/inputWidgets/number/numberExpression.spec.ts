import { describe, it, expect } from "vitest";
import { evaluateNumberExpression, isPlainNumber } from "./numberExpression";

describe("evaluateNumberExpression", () => {
    it("returns plain numbers unchanged", () => {
        expect(evaluateNumberExpression("42")).toBe(42);
        expect(evaluateNumberExpression("-5")).toBe(-5);
        expect(evaluateNumberExpression("3.5")).toBe(3.5);
    });

    it("evaluates arithmetic expressions", () => {
        expect(evaluateNumberExpression("10*2")).toBe(20);
        expect(evaluateNumberExpression("5 + 3")).toBe(8);
        expect(evaluateNumberExpression("(1+2)/3")).toBe(1);
        expect(evaluateNumberExpression("2^10")).toBe(1024);
    });

    it("respects a locale decimal separator", () => {
        expect(evaluateNumberExpression("3,5", ",")).toBe(3.5);
        expect(evaluateNumberExpression("10,5*2", ",")).toBe(21);
    });

    it("returns null for empty or incomplete / invalid input", () => {
        expect(evaluateNumberExpression("")).toBeNull();
        expect(evaluateNumberExpression("   ")).toBeNull();
        expect(evaluateNumberExpression("10*")).toBeNull();
        expect(evaluateNumberExpression("abc")).toBeNull();
    });

    it("returns null for non-finite results", () => {
        expect(evaluateNumberExpression("1/0")).toBeNull();
    });
});

describe("isPlainNumber", () => {
    it("is true for plain numbers", () => {
        expect(isPlainNumber("42")).toBe(true);
        expect(isPlainNumber("-5")).toBe(true);
        expect(isPlainNumber("3,5", ",")).toBe(true);
    });

    it("is false for expressions and incomplete input", () => {
        expect(isPlainNumber("10*2")).toBe(false);
        expect(isPlainNumber("10*")).toBe(false);
        expect(isPlainNumber("")).toBe(false);
        expect(isPlainNumber("abc")).toBe(false);
    });
});
