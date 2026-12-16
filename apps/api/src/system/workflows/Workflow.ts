import type { IWorkflow as IWorkflowBase, IWorkflowNode, IWorkflowEdge, IWorkflowConcurrency, WorkflowPriority, Hid } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import WorkflowSchema from "./WorkflowSchema.js";

/**
 * @file A workflow configuration document: its graph (nodes, edges) and the settings its jobs run
 * with (concurrency, priority, timeout, runAs, debug, …), read by the trigger service and the engine.
 */

/**
 * API-side workflow config: references are stored as hids. Mirrors the
 * ITimeline convention.
 */
export interface IWorkflow extends OverrideKeys<IWorkflowBase, {
    bundle: string | Hid<"Bundle">;
    runAs?: string | Hid<"Content__system__users">;
}> {}


/**
 * A workflow configuration document (`*.workflow.yml`). Describes the
 * control-flow graph (nodes + edges) and execution policies; data flows via
 * the job context, resolved with herp-expressions. Execution is done by the
 * workflow engine (jobs/runner), not by this config object.
 */
export default class Workflow extends BaseCollection {

    declare protected _schema: WorkflowSchema;
    declare protected _values: IWorkflow;
    public get values(): IWorkflow {
        return this._values;
    }

    public readonly name: string;
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly description: string;

    constructor(values: IWorkflow, schema: WorkflowSchema) {
        super(values, schema);
        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
    }

    public get schema(): WorkflowSchema {
        return this._schema;
    }

    public get debug(): boolean {
        return this.values.debug === true;
    }

    /** true suspends NEW runs (triggers, manual starts); config and
     *  already-created jobs are untouched. Absent = active. */
    public get disabled(): boolean {
        return this.values.disabled === true;
    }

    /** The assignees of a task of a run may cancel it (and with it the run). Absent = no. */
    public get cancellable(): boolean {
        return this.values.cancellable === true;
    }

    public get concurrency(): IWorkflowConcurrency | undefined {
        return this.values.concurrency;
    }

    /** When the jobs run (see WorkflowPriority); absent = normal. */
    public get priority(): WorkflowPriority {
        return this.values.priority === "background" ? "background" : "normal";
    }

    /** Job timeout in seconds of active execution time. */
    public get timeout(): number | undefined {
        return this.values.timeout;
    }

    /** Execution identity; absent = the triggering user. */
    public get runAs(): string | undefined {
        return this.values.runAs ? String(this.values.runAs) : undefined;
    }

    public get nodes(): IWorkflowNode[] {
        return this.values.nodes ?? [];
    }

    public get edges(): IWorkflowEdge[] {
        return this.values.edges ?? [];
    }

    cloneValues(): IWorkflow {
        return super.cloneValues() as IWorkflow;
    }
}
