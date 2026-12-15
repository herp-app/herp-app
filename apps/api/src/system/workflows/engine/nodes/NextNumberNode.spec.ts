import { jest } from "@jest/globals";
import type { IWorkflowNode } from "herp-types";
import type { INodeExecuteArgs } from "../NodeType.js";
import type { JobContext } from "../JobContext.js";
import type Workflow from "../../Workflow.js";
import type User from "../../../user/User.js";
import type { ICounterDraw } from "../../../counters/CounterService.js";

/**
 * @file Specs of the node "Next number": it draws the counters its format names and prints the
 * number like a serial field does, with the job's context for dates and record values. A counter
 * with a scope draws from the counter of the scope values the job's context gives. A number that
 * cannot be printed gives its counters back, and a format that draws nothing, or whose scope cannot
 * pick a counter, is refused when the workflow is saved.
 */

const next = jest.fn<(name: string) => Promise<ICounterDraw>>();
const release = jest.fn<(draw: ICounterDraw) => Promise<boolean>>();

jest.unstable_mockModule("../../../counters/CounterService.js", () => ({
    default: { getInstance: () => ({ next, release }) },
}));

const { NextNumberNode } = await import("./NextNumberNode.js");

describe("NextNumberNode", () => {

    const values: Record<string, number> = { invoiceNumber: 41, creditNumber: 6 };

    function executeArgs(config: Record<string, unknown>, paths: Record<string, unknown> = {}): INodeExecuteArgs {
        const node: IWorkflowNode = { id: "number", nodeType: "workflow/data/nextNumber" };
        const context = {
            buildResolverContext: () => ({
                currentDate: new Date("2026-12-09T10:00:00.000Z"),
                resolvePath: (contextKey: string, path: string): unknown => paths[`${contextKey}:${path}`],
            }),
        };
        return {
            workflow: { name: "numberspec" } as unknown as Workflow,
            node,
            config,
            inputs: {},
            context: context as unknown as JobContext,
            jobId: "job-1",
            user: {} as unknown as User,
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: () => undefined,
        };
    }

    function node(config: Record<string, unknown>): IWorkflowNode {
        return { id: "number", nodeType: "workflow/data/nextNumber", config };
    }

    beforeEach(() => {
        values.invoiceNumber = 41;
        values.creditNumber = 6;
        next.mockReset();
        next.mockImplementation(async (name) => {
            values[name] = (values[name] ?? 0) + 1;
            return { name, value: values[name] ?? 0, periodKey: null };
        });
        release.mockReset();
        release.mockResolvedValue(true);
    });

    it("draws the counter of the format and prints the number with the date and the leading zeros", async () => {
        const outcome = await new NextNumberNode().execute(executeArgs({ format: "R{{date(YY)}}-{{index(invoiceNumber;5)}}" }));

        expect(outcome).toEqual({ outputs: { number: "R26-00042", indices: { invoiceNumber: 42 } } });
        expect(next).toHaveBeenCalledTimes(1);
        expect(next).toHaveBeenCalledWith("invoiceNumber");
    });

    it("draws every counter once, also one the format names twice", async () => {
        const outcome = await new NextNumberNode().execute(executeArgs({ format: "{{index(invoiceNumber;3)}}/{{index(creditNumber;2)}}/{{index(invoiceNumber;1)}}" }));

        expect(outcome.outputs).toEqual({ number: "042/07/42", indices: { invoiceNumber: 42, creditNumber: 7 } });
        expect(next.mock.calls.map(([name]) => name)).toEqual(["invoiceNumber", "creditNumber"]);
    });

    it("reads the job's context in the format", async () => {
        const outcome = await new NextNumberNode().execute(executeArgs(
            { format: "{{context(nodes:/load/content/prefix;)}}{{index(invoiceNumber;4)}}" },
            { "nodes:/load/content/prefix": "RE-" },
        ));

        expect(outcome.outputs?.number).toBe("RE-0042");
    });

    it("gives the drawn numbers back when the format cannot be printed", async () => {
        const failing = new NextNumberNode().execute(executeArgs({ format: "{{context(nodes:/load/content/prefix;error:The invoice has no prefix)}}{{index(invoiceNumber;4)}}" }));

        await expect(failing).rejects.toThrow("The invoice has no prefix");
        expect(release).toHaveBeenCalledTimes(1);
        expect(release).toHaveBeenCalledWith({ name: "invoiceNumber", value: 42, periodKey: null });
    });

    it("draws a scoped counter from the counter of the scope values in the job's context", async () => {
        const outcome = await new NextNumberNode().execute(executeArgs(
            { format: "R{{context(nodes:/load/content/series;)}}-{{index(invoiceNumber;4;scope:nodes:/load/content/series)}}" },
            { "nodes:/load/content/series": "B" },
        ));

        expect(outcome.outputs).toEqual({ number: "RB-0001", indices: { "invoiceNumber;scope:nodes:/load/content/series": 1 } });
        expect(next).toHaveBeenCalledWith("invoiceNumber:B");
    });

    it("draws nothing when a scope value is missing", async () => {
        await expect(new NextNumberNode().execute(executeArgs({ format: "{{index(invoiceNumber;4;scope:nodes:/load/content/series)}}" })))
            .rejects.toThrow(/scope/);
        expect(next).not.toHaveBeenCalled();
    });

    it("refuses a format whose scope cannot pick a counter when the workflow is saved", () => {
        const type = new NextNumberNode();
        const workflow = { name: "numberspec" } as unknown as Workflow;

        expect(() => type.validateConfig(node({ format: "{{index(invoice:Number;4)}}" }), workflow)).toThrow(/":"/);
        expect(() => type.validateConfig(node({ format: "{{index(a;4)}}{{index(a;4;scope:nodes:/x)}}" }), workflow)).toThrow(/different scopes/);
        expect(() => type.validateConfig(node({ format: "{{index(a;4;series)}}" }), workflow)).toThrow(/scope/);
    });

    it("refuses a format that is missing or draws no counter when the workflow is saved", () => {
        const type = new NextNumberNode();
        const workflow = { name: "numberspec" } as unknown as Workflow;

        expect(() => type.validateConfig(node({ format: "R{{index(invoiceNumber;5)}}" }), workflow)).not.toThrow();
        expect(() => type.validateConfig(node({}), workflow)).toThrow(/needs a format/);
        expect(() => type.validateConfig(node({ format: "   " }), workflow)).toThrow(/needs a format/);
        expect(() => type.validateConfig(node({ format: "R{{date(YY)}}" }), workflow)).toThrow(/draws no counter/);
        // The position inside a list means nothing in a workflow.
        expect(() => type.validateConfig(node({ format: "{{index(a;2)}}{{parentIndex(2)}}" }), workflow)).toThrow(/parentIndex/);
    });

    it("refuses at run time what the save would refuse", async () => {
        await expect(new NextNumberNode().execute(executeArgs({ format: "R{{date(YY)}}" }))).rejects.toThrow(/draws no counter/);
        expect(next).not.toHaveBeenCalled();
    });

    it("keeps the format as it is typed and offers the expressions of a serial format in the designer", () => {
        const format = new NextNumberNode().configurationSchema.format as { expressions?: { mode: string; allowed: Array<string> } };

        // Stored, not resolved on save: the node resolves the format when it runs.
        expect(format.expressions).toEqual({ mode: "store", allowed: ["index", "date", "generate", "text", "context"] });
    });

    it("is a data node that undoes nothing: a drawn number stays drawn", () => {
        const type = new NextNumberNode();

        expect(type.meta.id).toBe("workflow/data/nextNumber");
        expect(type.meta.group).toBe("data");
        expect(type.compensable).not.toBe(true);
    });
});
