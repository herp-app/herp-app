import type { IWorkflowNode } from "herp-types";
import type EventLog from "../../eventLogs/EventLog.js";
import type Workflow from "../Workflow.js";
import type { IContentEventOccurrence, IContentEventTriggerConfig } from "./nodes/ContentEventTrigger.js";
import type { IJobContext, INodeRun, IWorkflowJobRecord } from "./types.js";
import { hasExpressions, resolve } from "herp-expressions";
import { resolveContextValue } from "herp-context";
import EventLogService from "../../eventLogs/EventLogService.js";
import PermissionService from "../../permissions/PermissionService.js";
import BundleService from "../../bundles/BundleService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import { ContentEventTrigger } from "./nodes/ContentEventTrigger.js";
import JobStore from "./JobStore.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";
import RunnerHost from "./RunnerHost.js";
import ContextService from "../../contexts/ContextService.js";
import { consoleError } from "../../utils/helper.js";

const CONTENT_TRIGGER_ID = "workflow/trigger/contentEvent";
const MANUAL_TRIGGER_ID = "workflow/trigger/manual";

/**
 * Turns occurrences into jobs. Content events arrive via the EventLog
 * content-change bus (the same in-process bus the Versions module and the
 * search indexer consume); manual triggers arrive via REST. The service only
 * CREATES jobs (applying the workflow's concurrency policy) — execution is
 * the runners' job, decoupled through the claimable job collection.
 */
class WorkflowTriggerService {
    private static instance: WorkflowTriggerService;

    public static getInstance(): WorkflowTriggerService {
        if (!WorkflowTriggerService.instance) {
            WorkflowTriggerService.instance = new WorkflowTriggerService();
        }
        return WorkflowTriggerService.instance;
    }

    /** Job creation is serialized: the concurrency-policy decision (check
     *  active siblings, then insert/cancel) is check-then-act — concurrent
     *  trigger handling would admit duplicates past drop/cancelRunning.
     *  Triggers only ever run in the API process (runners just claim), so an
     *  in-process chain is sufficient even with external runners. */
    private _creationChain: Promise<unknown> = Promise.resolve();

    private constructor() {}

    public init(): void {
        EventLogService.getInstance().on(["content"], ["create", "update", "delete"], (event) => {
            // The bus delivers synchronously inside the resolver call stack —
            // job creation must never block or fail the originating request.
            void this._onContentEvent(event).catch(e =>
                consoleError("WorkflowTriggerService: content event handling failed", e));
        });

        // Per-workflow execute permission (plan decision #5) for every
        // workflow with a manual trigger, so roles can be granted the button
        // without the admin-only config permissions. Workflows created at
        // runtime register theirs via registerExecutePermission().
        for (const workflow of WorkflowConfigService.getInstance().getWorkflows().data) {
            if (workflow.nodes.some(n => n.nodeType === MANUAL_TRIGGER_ID)) {
                this.registerExecutePermission(workflow);
            }
        }
    }

    public registerExecutePermission(workflow: Workflow): void {
        const bundle = BundleService.getInstance().getBundleById(workflow.bundle.toString());
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionService.createPermission({
            label: `Permission to execute the workflow ${workflow.name}`,
            type: "allow",
            schema: `Workflow__${bundle.name}__${workflow.name}`,
            actions: ["execute"],
        }));
    }

    private async _onContentEvent(event: EventLog): Promise<void> {
        const [, bundleName, entityName, contentHid] = event.values.source;
        const data = (event.values.payload?.data ?? {}) as Record<string, unknown>;
        const occurrence: IContentEventOccurrence = {
            action: event.values.action ?? "",
            bundle: bundleName,
            entity: entityName,
            contentHid,
            content: data.after as Record<string, unknown> | undefined,
            before: data.before as Record<string, unknown> | undefined,
            actor: data.actor as string | undefined,
            tenant: data.tenant as string | undefined,
        };

        const trigger = new ContentEventTrigger();
        for (const workflow of WorkflowConfigService.getInstance().getWorkflows().data) {
            for (const node of workflow.nodes) {
                if (node.nodeType !== CONTENT_TRIGGER_ID) continue;
                try {
                    if (!trigger.matches((node.config ?? {}) as IContentEventTriggerConfig, occurrence)) continue;
                    await this._createJob(workflow, node, occurrence, occurrence.actor);
                } catch (e) {
                    // One workflow's broken config (e.g. failing concurrency
                    // key expression) must not abort the fan-out for the rest.
                    consoleError(`Workflow "${workflow.name}": trigger handling failed`, e);
                }
            }
        }
    }

    /** Explicit start (button, scan, API). Returns the created job, or
     *  undefined when the concurrency policy dropped the trigger. */
    public async triggerManually(args: {
        workflow: Workflow;
        userHid: string;
        data?: Record<string, unknown>;
        /** Ambient tenant of the triggering request; data nodes forward it. */
        tenant?: string;
    }): Promise<IWorkflowJobRecord | undefined> {
        const node = args.workflow.nodes.find(n => n.nodeType === MANUAL_TRIGGER_ID);
        if (!node) {
            throw new Error(`Workflow "${args.workflow.name}" has no manual trigger`);
        }
        return this._createJob(
            args.workflow, node,
            { data: args.data ?? {}, actor: args.userHid, tenant: args.tenant },
            args.userHid,
        );
    }

    private _createJob(
        workflow: Workflow,
        triggerNode: IWorkflowNode,
        occurrence: Record<string, unknown>,
        actorHid: string | undefined,
    ): Promise<IWorkflowJobRecord | undefined> {
        const next = this._creationChain.then(() =>
            this._createJobSerialized(workflow, triggerNode, occurrence, actorHid));
        // Keep the chain alive on failures; the caller still sees the error.
        this._creationChain = next.catch(() => undefined);
        return next;
    }

    private async _createJobSerialized(
        workflow: Workflow,
        triggerNode: IWorkflowNode,
        occurrence: Record<string, unknown>,
        actorHid: string | undefined,
    ): Promise<IWorkflowJobRecord | undefined> {
        const store = JobStore.getInstance();
        const concurrencyKey = this._resolveConcurrencyKey(workflow, occurrence);

        // Concurrency policy (plan decision #6): parallel is the default and
        // needs no check; the others are decided against the active siblings
        // on the same key.
        const policy = workflow.concurrency?.policy ?? "parallel";
        if (policy !== "parallel") {
            const active = await store.findActive(String(workflow._hid), concurrencyKey);
            if (policy === "drop" && active.length > 0) return undefined;
            if (policy === "cancelRunning") {
                for (const sibling of active) {
                    if (!(await store.requestCancel(sibling._id))) continue;
                    try {
                        await WorkflowTaskService.getInstance().cancelForJob(sibling._id);
                    } catch (e) {
                        consoleError(`Task cancel cascade for ${sibling._id} failed`, e);
                    }
                }
            }
            // queue: create as pending; the runner defers it while an older
            // sibling is active (checked at claim time).
        }

        const runAsHid = workflow.runAs;
        const triggeredByHid = actorHid;
        if (!runAsHid && !triggeredByHid) {
            consoleError(`Workflow "${workflow.name}": trigger without actor and no runAs — skipped`);
            return undefined;
        }

        const now = new Date();
        const context: IJobContext = {
            trigger: occurrence,
            // Cloned: trigger and node outputs must never share one object.
            nodes: { [triggerNode.id]: structuredClone(occurrence) },
            vars: {},
            workflow: {
                name: workflow.name,
                label: workflow.label,
                hid: String(workflow._hid),
                startedAt: now.toISOString(),
            },
        };
        const triggerNodeRun: INodeRun = {
            nodeId: triggerNode.id,
            nodeType: triggerNode.nodeType,
            attempt: 1,
            status: "done",
            branch: "default",
            startedAt: now,
            endedAt: now,
            logs: [],
        };

        const job = await store.create({
            workflow: workflow.cloneValues(),
            context,
            triggerNodeRun,
            concurrencyKey,
            runAsHid: runAsHid ? String(runAsHid) : undefined,
            triggeredByHid,
        });
        RunnerHost.getInstance().poke();
        return job;
    }

    /** Resolve the workflow's concurrency key expression against the trigger
     *  occurrence (the only context that exists at creation time). */
    private _resolveConcurrencyKey(workflow: Workflow, occurrence: Record<string, unknown>): string | undefined {
        const key = workflow.concurrency?.key;
        if (!key) return undefined;
        if (!hasExpressions(key)) return key;
        const data = { trigger: { values: occurrence } };
        const resolved = resolve(key, {
            ...ContextService.getInstance().getSystemResolverContext(),
            resolvePath: (contextKey: string, path: string) => resolveContextValue(data, contextKey, path),
        });
        return resolved === undefined || resolved === null ? undefined : String(resolved);
    }
}

export default WorkflowTriggerService;
