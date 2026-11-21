import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../../Workflow.js";
import type { INodeExecuteArgs } from "../../NodeType.js";
import { jest } from "@jest/globals";
import { RemoveFromListNode } from "./RemoveFromListNode.js";

/**
 * @file Unit tests of the Remove from list node: by value every occurrence (incl. a hid against
 * its populated record), by index (negative from the end, an index the list does not have removes
 * nothing, a missing index fails), the save-time settings check and the untouched inputs.
 */

const HID = "Content__crm__customers.0123456789abcdef01234567";

async function run(config: Record<string, unknown>, inputs: Record<string, unknown>): Promise<Record<string, unknown> | undefined> {
    const log = jest.fn();
    const outcome = await new RemoveFromListNode().execute({ config, inputs, log } as unknown as INodeExecuteArgs);
    return outcome.outputs;
}

describe("RemoveFromListNode", () => {
    describe("by value", () => {
        it("removes every occurrence of each item", async () => {
            expect(await run({}, { list: ["a", "b", "a", "c", "a"], items: ["a", "c"] }))
                .toEqual({ list: ["b"], removed: 4, count: 1 });
        });

        it("matches a hid against its populated record and objects by value", async () => {
            const record = { _hid: HID, name: "Bergfeld GmbH" };
            expect(await run({ by: "value" }, { list: [record, HID, { a: 1 }, 5, "5"], items: [HID, { a: 1 }, 5] }))
                .toEqual({ list: ["5"], removed: 4, count: 1 });
        });

        it("removes the items of a list given in one row", async () => {
            expect(await run({}, { list: ["a", "b", "c"], items: [["a", "c"]] })).toEqual({ list: ["b"], removed: 2, count: 1 });
        });

        it("takes a single value and removes nothing without items", async () => {
            expect(await run({}, { list: ["a", "b"], items: "a" })).toEqual({ list: ["b"], removed: 1, count: 1 });
            expect(await run({}, { list: ["a", "b"] })).toEqual({ list: ["a", "b"], removed: 0, count: 2 });
            expect(await run({}, { items: ["a"] })).toEqual({ list: [], removed: 0, count: 0 });
        });
    });

    describe("by index", () => {
        const byIndex = { by: "index" };

        it("removes the item at the index; a negative index counts from the end", async () => {
            expect(await run(byIndex, { list: ["a", "b", "c"], index: 1 })).toEqual({ list: ["a", "c"], removed: 1, count: 2 });
            expect(await run(byIndex, { list: ["a", "b", "c"], index: -1 })).toEqual({ list: ["a", "b"], removed: 1, count: 2 });
            expect(await run(byIndex, { list: ["a", "b", "c"], index: "-3" })).toEqual({ list: ["b", "c"], removed: 1, count: 2 });
        });

        it("removes only that position, not equal items elsewhere", async () => {
            expect(await run(byIndex, { list: ["a", "a"], index: 0 })).toEqual({ list: ["a"], removed: 1, count: 1 });
        });

        it("removes nothing at an index the list does not have", async () => {
            expect(await run(byIndex, { list: ["a"], index: 1 })).toEqual({ list: ["a"], removed: 0, count: 1 });
            expect(await run(byIndex, { list: ["a"], index: -2 })).toEqual({ list: ["a"], removed: 0, count: 1 });
        });

        it("requires the index", async () => {
            await expect(run(byIndex, { list: ["a"] })).rejects.toThrow(/requires an `index` input to remove by index/);
        });
    });

    it("rejects an unknown mode at runtime and when the workflow is saved", async () => {
        await expect(run({ by: "name" }, { list: ["a"] })).rejects.toThrow(/`by` must be one of value, index/);
        const node = { id: "rm", nodeType: "workflow/list/remove", config: { by: "name" } } as IWorkflowNode;
        expect(() => new RemoveFromListNode().validateConfig(node, { name: "wf" } as Workflow)).toThrow(/Workflow "wf": node "rm"/);
    });

    it("does not change its inputs", async () => {
        const list = ["a", "b", "a"];
        await run({}, { list, items: ["a"] });
        await run({ by: "index" }, { list, index: 0 });
        expect(list).toEqual(["a", "b", "a"]);
    });
});
