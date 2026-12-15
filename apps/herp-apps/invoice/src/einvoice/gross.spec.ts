import { describe, expect, it } from "@jest/globals";
import { distributeNet, netPriceFromGross, netPriceFromLine, taxFromGross } from "./gross.js";

/**
 * @file Specs for the helpers that turn prices including VAT into the net amounts EN 16931 needs.
 */

const sum = (values: number[]): number => Math.round(values.reduce((total, value) => total + value * 100, 0)) / 100;

describe("taxFromGross", () => {
    it("takes the tax of a rate group out of its gross sum and rounds it once", () => {
        expect(taxFromGross(119, 19)).toBe(19);
        expect(taxFromGross(10, 19)).toBe(1.6);
        expect(taxFromGross(107, 7)).toBe(7);
        expect(taxFromGross(139.7, 19)).toBe(22.31);
        expect(taxFromGross(50, 0)).toBe(0);
    });
});

describe("netPriceFromGross", () => {
    it("derives the net unit price with four decimals", () => {
        expect(netPriceFromGross(11.9, 19)).toBe(10);
        expect(netPriceFromGross(9.99, 19)).toBe(8.395);
        expect(netPriceFromGross(24.95, 19)).toBe(20.9664);
    });
});

describe("netPriceFromLine", () => {
    it("derives the net unit price from the distributed line net so quantity x price gives the line net again", () => {
        expect(netPriceFromLine(50.33, 1)).toBe(50.33);
        expect(netPriceFromLine(62.9, 3)).toBe(20.9667);
        expect(netPriceFromLine(74.39, 2)).toBe(37.195);
        for (const [net, quantity] of [[50.33, 1], [62.9, 3], [74.39, 2], [1234.56, 7]] as const) {
            expect(Math.round(quantity * netPriceFromLine(net, quantity) * 100) / 100).toBe(net);
        }
    });

    it("takes the base quantity into account", () => {
        expect(netPriceFromLine(241, 5000, 1000)).toBe(48.2);
    });

    it("refuses a quantity of zero", () => {
        expect(() => netPriceFromLine(10, 0)).toThrow();
    });
});

describe("distributeNet", () => {
    it("gives the rounding remainder to the line with the largest cut so the nets add up to the group net", () => {
        const nets = distributeNet([10, 10, 10], 19, 30 - taxFromGross(30, 19));
        expect(nets).toEqual([8.41, 8.4, 8.4]);
        expect(sum(nets)).toBe(25.21);
    });

    it("takes a cent away when the rounded lines are above the group net", () => {
        const nets = distributeNet([0.65, 0.65, 0.65], 19, 1.95 - taxFromGross(1.95, 19));
        expect(sum(nets)).toBe(1.64);
        expect(nets).toEqual([0.54, 0.55, 0.55]);
    });

    it("moves the line that rounding moved the most", () => {
        // 59.90 / 1.19 = 50.3361 (rounded up by 0.0039), 74.85 / 1.19 = 62.8992 (up by 0.0008),
        // 4.95 / 1.19 = 4.1597 (up by 0.0003): the rounded sum 117.40 is one cent above the group net.
        const nets = distributeNet([59.9, 74.85, 4.95], 19, 139.7 - taxFromGross(139.7, 19));
        expect(sum(nets)).toBe(117.39);
        expect(nets).toEqual([50.33, 62.9, 4.16]);
    });

    it("meets a frozen group net of the source system", () => {
        expect(distributeNet([10, 10, 10], 19, 25.22)).toEqual([8.41, 8.41, 8.4]);
    });

    it("keeps the signs of negative amounts", () => {
        expect(distributeNet([-10], 19, -8.4)).toEqual([-8.4]);
        expect(sum(distributeNet([20, -10], 19, 8.4))).toBe(8.4);
    });

    it("refuses a target that would move a line by more than one cent", () => {
        expect(() => distributeNet([10, 10], 19, 17.5)).toThrow();
    });

    it("returns an empty list for no lines and a zero target", () => {
        expect(distributeNet([], 19, 0)).toEqual([]);
    });
});
