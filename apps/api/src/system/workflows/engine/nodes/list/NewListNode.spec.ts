import type { INodeExecuteArgs } from "../../NodeType.js";
import { NewListNode } from "./NewListNode.js";

/**
 * @file Unit tests of the New list node: empty items are left out by default (and kept when
 * switched off), a list item is not flattened, a single bound value becomes a one-item list and
 * the node sits in the Lists sub-group of the data group.
 */

async function run(config: Record<string, unknown>, inputs: Record<string, unknown>): Promise<Record<string, unknown> | undefined> {
    const outcome = await new NewListNode().execute({ config, inputs } as unknown as INodeExecuteArgs);
    return outcome.outputs;
}

describe("NewListNode", () => {
    it("builds the list from its items and leaves out empty ones by default", async () => {
        expect(await run({}, { items: ["a", undefined, null, "", 0, false, "b"] }))
            .toEqual({ list: ["a", 0, false, "b"], count: 4 });
        expect(await run({ dropEmpty: true }, { items: [undefined] })).toEqual({ list: [], count: 0 });
    });

    it("keeps empty items when switched off", async () => {
        expect(await run({ dropEmpty: false }, { items: ["a", null, ""] }))
            .toEqual({ list: ["a", null, ""], count: 3 });
    });

    it("does not flatten an item that is itself a list", async () => {
        expect(await run({}, { items: [["a", "b"], "c"] })).toEqual({ list: [["a", "b"], "c"], count: 2 });
    });

    it("takes a single bound value as one item and no items as an empty list", async () => {
        expect(await run({}, { items: "only" })).toEqual({ list: ["only"], count: 1 });
        expect(await run({}, {})).toEqual({ list: [], count: 0 });
    });

    it("does not change its input", async () => {
        const items = ["a", null];
        await run({}, { items });
        expect(items).toEqual(["a", null]);
    });

    it("is a data node in the Lists sub-group with pickable list outputs", () => {
        const descriptor = new NewListNode().describe();
        expect(descriptor).toMatchObject({ id: "workflow/list/new", group: "data", subGroup: "Lists", initialConfig: { dropEmpty: true } });
        expect(descriptor.outputSchema?.list?.fieldType).toBe("multiple");
        expect(descriptor.outputSchema?.count?.fieldType).toBe("number");
    });

    it("rejects a non-boolean dropEmpty setting", async () => {
        await expect(run({ dropEmpty: "yes" }, { items: ["a"] })).rejects.toThrow(/dropEmpty/);
    });
});
