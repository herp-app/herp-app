import { jest } from '@jest/globals';

const getConfigurationsByType = jest.fn<() => Promise<Array<unknown>>>().mockResolvedValue([]);
jest.unstable_mockModule('../../../configurations/ConfigurationService.js', () => ({
    default: { getInstance: () => ({ getConfigurationsByType }) },
}));

const { default: ListService } = await import("../../../lists/ListService.js");
const { ConvertNode } = await import("./ConvertNode.js");

beforeAll(async () => {
    await ListService.getInstance().init();
});

function run(node: InstanceType<typeof ConvertNode>, inputs: Record<string, unknown>) {
    return node.execute({ inputs } as never);
}

describe("ConvertNode", () => {
    it("converts within a dimension via the list factors", async () => {
        const node = new ConvertNode();
        const outcome = await run(node, { value: { amount: 1.5, unit: "h" }, to: "min" });
        expect(outcome.outputs).toEqual({ value: { amount: 90, unit: "min", baseAmount: 5400 }, amount: 90 });
    });

    it("rejects cross-dimension conversion and units without factors", async () => {
        const node = new ConvertNode();
        await expect(run(node, { value: { amount: 1, unit: "kg" }, to: "m" })).rejects.toThrow(/cannot be converted/);
        await expect(run(node, { value: { amount: 1, unit: "nope" }, to: "m" })).rejects.toThrow(/unknown unit/);
    });

    it("rejects non-measure input", async () => {
        const node = new ConvertNode();
        await expect(run(node, { value: 5, to: "m" })).rejects.toThrow(/measure value/);
    });

    it("offers only convertible units as targets", () => {
        const node = new ConvertNode();
        const items = (node.inputSchema.to as unknown as { items: Record<string, string> }).items;
        expect(items.min).toBe("Minute");
        expect(items.EUR).toBeUndefined();
    });
});
