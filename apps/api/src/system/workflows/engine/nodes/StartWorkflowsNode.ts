import type { IWorkflowNode } from "herp-types";
import type Workflow from "../../Workflow.js";
import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import WorkflowTriggerService from "../WorkflowTriggerService.js";
import { field } from "./nodeFields.js";
import { ambientTenant } from "./nodeInputs.js";
import { signalOf } from "./StartedByWorkflowTrigger.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";

/**
 * @file Node type `workflow/logic/startWorkflows` ("Start other workflows"): sends a signal, and
 * every active workflow with the trigger "Started by another workflow" on that signal gets a run of
 * its own. The node goes on at once, it does not wait for those runs. So an installation hangs its
 * own steps onto the workflow of an app without changing it, and a workflow hands many records to
 * other workflows, one run each.
 */

/** The chain of workflows that led to a run, as its trigger carries it; empty for a run nobody started. */
function chainOf(trigger: Record<string, unknown>): string[] {
    const caller = trigger.caller;
    const chain = caller && typeof caller === "object" ? (caller as { chain?: unknown }).chain : undefined;
    return Array.isArray(chain) ? chain.filter((hid): hid is string => typeof hid === "string") : [];
}

/**
 * Starts the workflows that listen to the configured signal: in the order of their triggers, each
 * as its own runAs, else as the user of this run, in the tenant of this run. The data input is
 * handed over as it is. A chain of workflows that start each other is at most five levels deep and
 * never holds a workflow twice: either stops this node with a message that says so. A workflow
 * whose concurrency policy drops the start is listed under `dropped`.
 */
export class StartWorkflowsNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.startWorkflows,
        group: "logic",
        label: "Start other workflows",
        description: "Starts every workflow that listens to the signal, each in a run of its own",
        icon: "call_made",
    };

    public override readonly summary = ["signal: {config.signal}"];

    public override readonly configurationSchema = {
        signal: field("signal", "string", "Signal name", {
            description: "Every workflow with the trigger \"Started by another workflow\" on this signal is started",
        }),
        onFailure: field("onFailure", "enumeration", "When a workflow cannot be started", {
            optional: true,
            items: { stop: "Stop this run", continue: "Log it and go on" },
            description: "What happens when the run of a listening workflow cannot be created. Without a choice this run stops.",
        }),
    };

    public override readonly inputSchema = {
        data: field("data", "unknown", "Data", {
            optional: true,
            description: "Handed to the started workflows as trigger.data",
        }),
    };

    public override readonly outputSchema = {
        started: field("started", "unknown", "Started runs", { description: "Per started run its workflow, the workflow's name and the run" }),
        count: field("count", "number", "Number of started runs"),
        dropped: field("dropped", "unknown", "Not started", { description: "The workflows whose concurrency policy dropped the start" }),
        failed: field("failed", "unknown", "Failed starts", { description: "The workflows whose run could not be created, with the reason" }),
    };

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        if (signalOf(node).length === 0) {
            throw new Error(`Workflow "${workflow.name}": the node "${node.id}" needs a signal name`);
        }
    }

    public async execute({ workflow, node, config, inputs, context, user, jobId, log }: INodeExecuteArgs): Promise<INodeOutcome> {
        const signal = signalOf(node);
        if (signal.length === 0) {
            throw new Error("Start other workflows requires a signal name");
        }
        const data = inputs.data;
        const result = await WorkflowTriggerService.getInstance().startBySignal({
            signal,
            data: data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : data === undefined || data === null ? {} : { value: data },
            actorHid: user._hid.toString(),
            tenant: ambientTenant(context),
            caller: { workflow: workflow._hid.toString(), job: jobId, chain: chainOf(context.data.trigger) },
            continueOnFailure: (config as { onFailure?: unknown }).onFailure === "continue",
        });
        for (const failure of result.failed) {
            log("warning", `Workflow "${failure.name}" could not be started: ${failure.error}`);
        }
        if (result.started.length === 0 && result.dropped.length === 0 && result.failed.length === 0) {
            log("info", `No workflow listens to the signal "${signal}"`);
        }
        return { outputs: { started: result.started, count: result.started.length, dropped: result.dropped, failed: result.failed } };
    }
}
