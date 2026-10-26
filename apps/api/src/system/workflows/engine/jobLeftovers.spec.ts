import type { IJobContext, INodeRun } from "./types.js";
import TestSetup from "../../../../test/TestSetup.js";
import NodeTypeService from "./NodeTypeService.js";
import { awaitsUndo, describeLeftovers, jobLeftovers } from "./jobLeftovers.js";

/**
 * @file Unit specs of the leftovers of a job that ends without an undo: which runs count (the
 * compensation sweep's selection), how their effects are named from the compensation snapshots,
 * the capped list and its description for the system log.
 */

const context = (): IJobContext => ({ trigger: {}, nodes: {}, vars: {}, workflow: {} });

function run(nodeId: string, nodeType: string, extra: Partial<INodeRun> = {}): INodeRun {
    return {
        nodeId, nodeType, attempt: 1, status: "done",
        startedAt: new Date(), endedAt: new Date(), logs: [], ...extra,
    };
}

const CREATE = "workflow/data/create";
const created = (nodeId: string, hid: string, extra: Partial<INodeRun> = {}): INodeRun =>
    run(nodeId, CREATE, { compensation: { content: { _hid: hid } }, ...extra });

describe("jobLeftovers", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });

    it("lists the effects an undo would cover, in execution order, named by their node type", () => {
        const leftovers = jobLeftovers("cancelled", [
            run("start", "workflow/trigger/menu"),
            created("order", "Content__a__orders.62fdfc4ef03c9f6631ad5b8f"),
            run("note", "workflow/utility/value"),
            // Took effect, then a later step of the same run failed: undone by the sweep, so listed too.
            created("line", "Content__a__lines.62fdfc4ef03c9f6631ad5b90", { status: "failed", error: "boom" }),
            // Failed before taking effect.
            run("other", CREATE, { status: "failed", error: "refused" }),
            // A loop child carries its real node id.
            created("item", "Content__a__items.62fdfc4ef03c9f6631ad5b91", { containerId: "loop", iteration: 0 }),
        ], context());

        expect(leftovers).toEqual({
            cause: "cancelled",
            effects: [
                { nodeId: "order", target: "Content__a__orders.62fdfc4ef03c9f6631ad5b8f" },
                { nodeId: "line", target: "Content__a__lines.62fdfc4ef03c9f6631ad5b90" },
                { nodeId: "item", target: "Content__a__items.62fdfc4ef03c9f6631ad5b91" },
            ],
        });
    });

    it("is undefined when no run took an effect", () => {
        expect(jobLeftovers("crashed", [run("start", "workflow/trigger/menu"), run("note", "workflow/utility/value")], context())).toBeUndefined();
        expect(jobLeftovers("crashed", [], context())).toBeUndefined();
    });

    it("counts undo data of an unregistered node type without naming it, and falls back to the published outputs", () => {
        const leftovers = jobLeftovers("crashed", [
            run("gone", "app/removed/node", { compensation: { id: 1 } }),
            // An unregistered type without undo data: nothing an undo could cover.
            run("unknown", "app/removed/other"),
            // Persisted before the compensation field: the published outputs are the undo data.
            run("legacy", CREATE),
        ], { ...context(), nodes: { legacy: { content: { _hid: "Content__a__orders.62fdfc4ef03c9f6631ad5b92" } } } });

        expect(leftovers?.effects).toEqual([
            { nodeId: "gone" },
            { nodeId: "legacy", target: "Content__a__orders.62fdfc4ef03c9f6631ad5b92" },
        ]);
        expect(awaitsUndo(run("gone", "app/removed/node", { compensation: {} }), undefined)).toBe(true);
        expect(awaitsUndo(run("unknown", "app/removed/other"), undefined)).toBe(false);
    });

    it("caps the listed effects and counts the rest", () => {
        const runs = Array.from({ length: 103 }, (_, index) => created(`n${index}`, `Content__a__orders.${index}`));
        const leftovers = jobLeftovers("cancelled", runs, context());

        expect(leftovers?.effects).toHaveLength(100);
        expect(leftovers?.effects.at(-1)).toEqual({ nodeId: "n99", target: "Content__a__orders.99" });
        expect(leftovers?.omitted).toBe(3);
    });

    it("describes the effects one per line for the system log", () => {
        expect(describeLeftovers({
            cause: "cancelled",
            effects: [{ nodeId: "order", target: "Content__a__orders.1" }, { nodeId: "gone" }],
            omitted: 2,
        })).toBe(`node "order": Content__a__orders.1\nnode "gone"\n… and 2 more`);
    });
});
