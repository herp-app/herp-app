import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { ICounterDraw } from "../../../counters/CounterService.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import { parse, resolveExpressions, type Expression } from "herp-expressions";
import { counterNamesOf, drawCounters } from "../../../counters/counterDraws.js";
import { counterDrawsOf, indexFormatProblems, printedScopeValue } from "../../../counters/counterScope.js";

/**
 * @file Node type `workflow/data/nextNumber`: draws the next value of the counters its format
 * names (`{{index(name;length)}}`) and prints the number, as a serial field does when a record is
 * created. It is for a number a record gets later than its creation, like the number of an invoice
 * when the invoice is issued. The format reads dates and the job's context like every node input.
 * A counter may have a scope (`{{index(invoiceNumber;5;scope:nodes:/load/content/series)}}`): the
 * scope values from the job's context pick the counter it draws from (counterScope.ts).
 *
 * A drawn number stays drawn: the node undoes nothing when a later node fails, because the number
 * may already stand on a record. So write it to the record in the next node. Only a format that
 * cannot be printed gives its numbers back, before anything could use them.
 */

/** Reads the format of a node's config, refused when it is missing or draws no counter. */
function expressionsOf(config: Record<string, unknown> | undefined, where: string): Array<Expression> {
    const format = typeof config?.format === "string" ? config.format.trim() : "";
    if (format.length === 0) {
        throw new Error(`${where} needs a format, for example R{{date(YY)}}{{index(invoiceNumber;5)}}`);
    }
    const expressions = parse(format);
    if (expressions.some((expression) => expression.type === "parentIndex")) {
        throw new Error(`${where}: the format uses parentIndex, the position inside a list, which a workflow does not have`);
    }
    if (counterNamesOf(expressions).length === 0) {
        throw new Error(`${where}: the format draws no counter — name one with {{index(name;length)}}`);
    }
    const problems = indexFormatProblems(format, "any");
    if (problems.length > 0) {
        throw new Error(`${where}: ${problems.join(" ")}`);
    }
    return expressions;
}

export class NextNumberNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.nextNumber,
        group: "data",
        label: "Next number",
        description: "Draws the next number of a counter and prints it in a format, like a serial field — for a number a record gets "
            + "later than its creation, such as an invoice number when the invoice is issued",
        icon: "pin",
    };

    public override readonly summary = ["{config.format}"];

    public override readonly configurationSchema = {
        format: field("format", "string", "Format", {
            description: "The number as a serial field writes it, for example R{{date(YY)}}{{index(invoiceNumber;5)}}. Every "
                + "{{index(name;length)}} draws the next value of that counter. A counter starts at 1 and can be set up under Counters.",
            // Kept as typed, like the format of a serial field: the node resolves it when it runs.
            expressions: { mode: "store", allowed: ["index", "date", "generate", "text", "context"] },
        }),
    };

    public override readonly outputSchema = {
        number: field("number", "string", "Number", { description: "The printed number" }),
        indices: field("indices", "unknown", "Counter values", { description: "The value drawn from each counter, by counter name (a scoped counter by its name and scope)" }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        expressionsOf(node.config, `Workflow "${workflow.name}": Next-number node "${node.id}"`);
    }

    public async execute({ config, context, node }: INodeExecuteArgs): Promise<INodeOutcome> {
        const expressions = expressionsOf(config, `Next-number node "${node.id}"`);
        const resolverContext = context.buildResolverContext();
        const draws = counterDrawsOf(expressions, printedScopeValue(expressions, resolverContext.resolvePath));
        if (!draws) {
            throw new Error(`Next-number node "${node.id}": a counter scope of the format has no value in the job's context, so no counter is drawn`);
        }
        const { indices, counterDraws } = await drawCounters(draws);
        try {
            const number = String(resolveExpressions(expressions, { ...resolverContext, indices }));
            return { outputs: { number, indices } };
        } catch (error) {
            // Nothing saw the numbers yet: give them back, so a broken format leaves no gap.
            await NextNumberNode._release(counterDraws);
            throw error;
        }
    }

    private static async _release(draws: ReadonlyArray<ICounterDraw>): Promise<void> {
        const { default: CounterService } = await import("../../../counters/CounterService.js");
        // The last draw first, like a failed write gives its numbers back.
        for (const draw of [...draws].reverse()) {
            await CounterService.getInstance().release(draw);
        }
    }
}
