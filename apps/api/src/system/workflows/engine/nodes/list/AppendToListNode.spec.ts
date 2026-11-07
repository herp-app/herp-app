import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../../Workflow.js";
import type { INodeExecuteArgs } from "../../NodeType.js";
import { jest } from "@jest/globals";
import { AppendToListNode } from "./AppendToListNode.js";

/**
 * @file Unit tests of the Add to list node: positions end/start/index (negative from the end,
 * insert clamped to the ends), merge without duplicates (incl. a hid against its populated
 * record), empty new items, replace (set at) incl. the failure on an index the list does not
 * have, the save-time check of replace without "At index" and the untouched inputs.
 */

const HID = "Content__crm__customers.0123456789abcdef01234567";

async function run(config: Record<string, unknown>, inputs: Record<string, unknown>): Promise<Record<string, unknown> | undefined> {
    const log = jest.fn();
    const outcome = await new AppendToListNode().execute({ config, inputs, log } as unknown as INodeExecuteArgs);
    return outcome.outputs;
}

describe("AppendToListNode", () => {
    describe("insert", () => {
        it("adds at the end by default, item by item", async () => {
            expect(await run({}, { list: ["a"], items: ["b", "c"] })).toEqual({ list: ["a", "b", "c"], added: 2, count: 3 });
        });

        it("adds the items of a list given in one row, not the list itself", async () => {
            expect(await run({ unique: true }, { list: ["a"], items: [["a", "b"], "c"] }))
                .toEqual({ list: ["a", "b", "c"], added: 2, count: 3 });
        });

        it("adds at the start", async () => {
            expect(await run({ position: "start" }, { list: ["a"], items: ["b", "c"] }))
                .toEqual({ list: ["b", "c", "a"], added: 2, count: 3 });
        });

        it("adds at an index; a negative index counts from the end", async () => {
            expect(await run({ position: "index" }, { list: ["a", "b", "c"], items: ["x"], index: 1 }))
                .toEqual({ list: ["a", "x", "b", "c"], added: 1, count: 4 });
            expect(await run({ position: "index" }, { list: ["a", "b", "c"], items: ["x"], index: -1 }))
                .toEqual({ list: ["a", "b", "c", "x"], added: 1, count: 4 });
            expect(await run({ position: "index" }, { list: ["a", "b", "c"], items: ["x"], index: -2 }))
                .toEqual({ list: ["a", "b", "x", "c"], added: 1, count: 4 });
            expect(await run({ position: "index" }, { list: ["a", "b"], items: ["x"], index: "0" }))
                .toEqual({ list: ["x", "a", "b"], added: 1, count: 3 });
        });

        it("clamps an index beyond the ends to the start or the end", async () => {
            expect(await run({ position: "index" }, { list: ["a", "b"], items: ["x"], index: 10 }))
                .toEqual({ list: ["a", "b", "x"], added: 1, count: 3 });
            expect(await run({ position: "index" }, { list: ["a", "b"], items: ["x"], index: -10 }))
                .toEqual({ list: ["x", "a", "b"], added: 1, count: 3 });
        });

        it("requires the index for At index", async () => {
            await expect(run({ position: "index" }, { list: ["a"], items: ["x"] })).rejects.toThrow(/requires an `index` input/);
        });

        it("starts a new list from an absent list and takes a single value as a one-item list", async () => {
            expect(await run({}, { items: ["a"] })).toEqual({ list: ["a"], added: 1, count: 1 });
            expect(await run({}, { list: "first", items: "second" })).toEqual({ list: ["first", "second"], added: 1, count: 2 });
        });

        it("spreads one level only: a list inside a row's list stays one item", async () => {
            expect(await run({}, { list: [], items: [[["a", "b"]]] })).toEqual({ list: [["a", "b"]], added: 1, count: 1 });
        });
    });

    describe("without duplicates", () => {
        it("skips items already in the list and repeats among the new ones", async () => {
            expect(await run({ unique: true }, { list: ["a", "b"], items: ["b", "c", "c", "a", "d"] }))
                .toEqual({ list: ["a", "b", "c", "d"], added: 2, count: 4 });
        });

        it("treats a hid and its populated record as the same item, other objects by value", async () => {
            const record = { _hid: HID, name: "Bergfeld GmbH" };
            expect(await run({ unique: true }, { list: [record], items: [HID, { a: 1 }, { a: 1 }, 5, "5"] }))
                .toEqual({ list: [record, { a: 1 }, 5, "5"], added: 3, count: 4 });
            expect(await run({ unique: true }, { list: [HID], items: [{ _hid: HID, name: "other copy" }] }))
                .toEqual({ list: [HID], added: 0, count: 1 });
        });

        it("keeps duplicates when off", async () => {
            expect(await run({}, { list: ["a"], items: ["a", "a"] })).toEqual({ list: ["a", "a", "a"], added: 2, count: 3 });
        });

        it("merges at the start too", async () => {
            expect(await run({ unique: true, position: "start" }, { list: ["a"], items: ["a", "b"] }))
                .toEqual({ list: ["b", "a"], added: 1, count: 2 });
        });
    });

    describe("empty items", () => {
        it("leaves out empty new items by default", async () => {
            expect(await run({}, { list: ["a"], items: [undefined, null, "", "b"] })).toEqual({ list: ["a", "b"], added: 1, count: 2 });
            expect(await run({}, { list: ["a"], items: null })).toEqual({ list: ["a"], added: 0, count: 1 });
        });

        it("keeps them when switched off", async () => {
            expect(await run({ dropEmpty: false }, { list: ["a"], items: [null, ""] }))
                .toEqual({ list: ["a", null, ""], added: 2, count: 3 });
        });
    });

    describe("replace (set at)", () => {
        const replace = { position: "index", mode: "replace" };

        it("replaces the item at the index with the first item", async () => {
            expect(await run(replace, { list: ["a", "b", "c"], items: ["x", "y"], index: 1 }))
                .toEqual({ list: ["a", "x", "c"], added: 1, count: 3 });
            expect(await run(replace, { list: ["a", "b", "c"], items: ["x"], index: -1 }))
                .toEqual({ list: ["a", "b", "x"], added: 1, count: 3 });
        });

        it("fails on an index the list does not have", async () => {
            await expect(run(replace, { list: ["a", "b"], items: ["x"], index: 2 }))
                .rejects.toThrow("Add to list node cannot replace the item at index 2: the list has 2 item(s)");
            await expect(run(replace, { list: ["a", "b"], items: ["x"], index: -3 })).rejects.toThrow(/cannot replace the item at index -3/);
            await expect(run(replace, { list: [], items: ["x"], index: 0 })).rejects.toThrow(/cannot replace/);
        });

        it("replaces nothing without a (non-empty) item", async () => {
            expect(await run(replace, { list: ["a"], items: [null], index: 5 })).toEqual({ list: ["a"], added: 0, count: 1 });
        });

        it("skips a replacing item that is already elsewhere in the list when without duplicates", async () => {
            expect(await run({ ...replace, unique: true }, { list: ["a", "b"], items: ["a"], index: 1 }))
                .toEqual({ list: ["a", "b"], added: 0, count: 2 });
            expect(await run({ ...replace, unique: true }, { list: ["a", "b"], items: ["b"], index: 1 }))
                .toEqual({ list: ["a", "b"], added: 1, count: 2 });
        });

        it("replaces only at an index — at runtime and when the workflow is saved", async () => {
            await expect(run({ mode: "replace" }, { list: ["a"], items: ["x"], index: 0 })).rejects.toThrow(/replaces only at an index/);
            const node = { id: "add", nodeType: "workflow/list/append", config: { mode: "replace", position: "end" } } as IWorkflowNode;
            expect(() => new AppendToListNode().validateConfig(node, { name: "wf" } as Workflow))
                .toThrow("Workflow \"wf\": node \"add\": Add to list node replaces only at an index — set the position to \"At index\"");
            const valid = { ...node, config: { mode: "replace", position: "index" } } as IWorkflowNode;
            expect(() => new AppendToListNode().validateConfig(valid, { name: "wf" } as Workflow)).not.toThrow();
        });
    });

    it("rejects unknown settings", async () => {
        await expect(run({ position: "middle" }, { list: [], items: ["a"] })).rejects.toThrow(/position/);
        await expect(run({ unique: "yes" }, { list: [], items: ["a"] })).rejects.toThrow(/unique/);
    });

    it("does not change its inputs", async () => {
        const list = ["a", "b"];
        const items = ["c"];
        await run({ position: "start" }, { list, items });
        await run({ position: "index", mode: "replace" }, { list, items, index: 0 });
        expect(list).toEqual(["a", "b"]);
        expect(items).toEqual(["c"]);
    });
});
