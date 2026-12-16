import type { IWorkflowNode, WorkflowPriority } from "herp-types";
import { SCAN_CODE_MAX_BYTES } from "herp-core";
import { WORKFLOW_JOB_META_PATHS, WORKFLOW_NODE_TYPES, parseContentHid } from "herp-types";
import type EventLog from "../../eventLogs/EventLog.js";
import type User from "../../user/User.js";
import type Workflow from "../Workflow.js";
import type { IContentEventOccurrence, IContentEventTriggerConfig } from "./nodes/ContentEventTrigger.js";
import type { ICronTriggerConfig, ICronTriggerOccurrence } from "./nodes/CronTrigger.js";
import type { IScheduledQueryOccurrence, IScheduledQueryTriggerConfig } from "./nodes/ScheduledQueryTrigger.js";
import type { IFilter } from "../../filters/Filter.js";
import type { IJobContext, INodeRun, IWorkflowJobRecord } from "./types.js";
import type { ResolverContext } from "herp-expressions";
import { hasExpressions, resolve } from "herp-expressions";
import { resolveContextValue } from "herp-context";
import { Cron } from "croner";
import { resolveExpressionsDeep } from "./JobContext.js";
import EventLogService from "../../eventLogs/EventLogService.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import { ContentEventTrigger } from "./nodes/ContentEventTrigger.js";
import { SCHEDULED_QUERY_DEFAULT_LIMIT } from "./nodes/ScheduledQueryTrigger.js";
import { scanPayloadSchema } from "./nodes/ScanTrigger.js";
import { signalOf } from "./nodes/StartedByWorkflowTrigger.js";
import { parseConditions } from "./nodes/conditions.js";
import JobStore from "./JobStore.js";
import type { ITriggerBlock } from "./JobStore.js";
import JobDocumentService from "./JobDocumentService.js";
import TriggerStateStore from "./TriggerStateStore.js";
import WorkflowTaskService from "../tasks/WorkflowTaskService.js";
import RunnerHost from "./RunnerHost.js";
import ContextService from "../../contexts/ContextService.js";
import CronService from "../../cron/CronService.js";
import UserService from "../../user/UserService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import { hidOf } from "../../utils/helper.js";
import { consoleError } from "../../utils/helper.js";
import { stripSensitive } from "../../utils/sensitiveValues.js";
import { currentJobCause } from "../../utils/jobCause.js";
import DataError from "../../systemLogMessages/DataError.js";
import NotFoundError from "../../systemLogMessages/NotFoundError.js";
import ValidationError from "../../schemas/ValidationError.js";

/**
 * @file Turns trigger occurrences into workflow jobs: content events from the EventLog bus (none for
 * a write that asked to start no workflow, see IContentEvent.skipWorkflowTriggering),
 * schedules, external starts (manual, menu, mobile and scan triggers, selected by source and
 * key; the source is recorded as `context.trigger.source`; a scan payload is validated by the
 * scan trigger's payload schema) and the signal a running workflow sends to start others
 * (`startBySignal`, at most five levels deep and never a workflow twice in one chain). An unknown workflow trigger is a NotFoundError (404), a
 * disabled workflow a DataError (409), an invalid scan payload a ValidationError (400), a
 * once-per-record start blocked by unresolved leftovers (records an earlier run left behind: its
 * undo failed, or it was cancelled or crashed after creating them) a DataError (409).
 * It only creates jobs under the workflow's concurrency policy (coalesce: a start joins the
 * waiting job of its key from the same trigger, user and tenant, and is answered with it) and gives each job its
 * priority: background for a background workflow, and for the content events and signals of a
 * background job (their cause), else normal. Permissions are checked by WorkflowResolver,
 * execution belongs to the runners.
 */

const CONTENT_TRIGGER_ID = WORKFLOW_NODE_TYPES.triggerContentEvent;
const STARTED_BY_WORKFLOW_TRIGGER_ID = WORKFLOW_NODE_TYPES.triggerStartedByWorkflow;

/** How deep workflows may start each other: the workflow a chain begins with is level one. */
export const WORKFLOW_START_CHAIN_MAX_LEVELS = 5;

/** What a signal started: the runs, the workflows whose concurrency policy dropped the start, and the ones whose run could not be created. */
export interface IStartBySignalResult {
    started: Array<{ workflow: string; name: string; job: string }>;
    dropped: Array<{ workflow: string; name: string }>;
    failed: Array<{ workflow: string; name: string; error: string }>;
}
/** How a job is created besides its trigger occurrence. */
interface ICreateJobOptions {
    /** Last gate before the insert (after the concurrency-policy decision
     *  and the actor guard): claims external per-occurrence state, e.g.
     *  the scheduled-query refire guard. false → skip the create. Runs
     *  BEFORE store.create on purpose: a job lost to a crash in between
     *  is accepted, a duplicate (reminder mail) is not. */
    beforeCreate?: () => Promise<boolean>;
    /** A background job caused the start (its write, its signal): the job runs in the background too. */
    causedInBackground?: boolean;
}

/** A job that waits and has not begun: pending with nothing done but its trigger (a job the queue
 *  released counts, one that woke up, was resumed or lost its runner midway does not). */
function notBegun(job: IWorkflowJobRecord): boolean {
    return job.status === "pending" && job.nodeRuns.length === 1 && !job.waitState && !job.resume;
}

const CRON_TRIGGER_ID = WORKFLOW_NODE_TYPES.triggerCron;
const SCHEDULED_QUERY_TRIGGER_ID = WORKFLOW_NODE_TYPES.triggerScheduledQuery;

/** Explicitly fired trigger sources sharing the selection/payload contract
 *  of `triggerExternal`. Later members: bulk, webhook. */
export type ExternalTriggerSource = "manual" | "menu" | "mobile" | "scan";
/** Node type each external source selects. Single source of the external
 *  trigger set: WorkflowResolver derives the keyed execute permissions from
 *  it, the trigger routes their `source` enums. */
export const EXTERNAL_TRIGGER_NODE_TYPES: Readonly<Record<ExternalTriggerSource, string>> = {
    manual: WORKFLOW_NODE_TYPES.triggerManual,
    menu: WORKFLOW_NODE_TYPES.triggerMenu,
    mobile: WORKFLOW_NODE_TYPES.triggerMobile,
    scan: WORKFLOW_NODE_TYPES.triggerScan,
};

/**
 * Turns occurrences into jobs. Content events arrive via the EventLog
 * content-change bus (the same in-process bus the Versions module and the
 * search indexer consume); manual triggers arrive via REST. The app only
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

        // The per-workflow execute permissions of the external triggers are
        // registered by WorkflowResolver (permissions live in resolvers only).

        this.syncScheduledTriggers();
    }

    /**
     * Reject invalid cron expressions in a workflow's cron/scheduled-query
     * trigger nodes. Called by WorkflowConfigService BEFORE persisting a
     * create/update, so the author gets immediate feedback instead of a
     * silently-logged registration failure. Missing/empty schedules are not
     * rejected here — syncScheduledTriggers logs and skips those.
     */
    public validateScheduledTriggers(workflow: Workflow): void {
        for (const node of workflow.nodes) {
            if (node.nodeType !== CRON_TRIGGER_ID && node.nodeType !== SCHEDULED_QUERY_TRIGGER_ID) { continue; }
            const schedule = ((node.config ?? {}) as ICronTriggerConfig).schedule;
            if (typeof schedule !== "string" || schedule.length === 0) { continue; }
            try {
                // Pattern-only construction probe: validates, schedules nothing.
                new Cron(schedule, { paused: true }).stop();
            } catch (e) {
                throw new Error(`Workflow "${workflow.name}": node "${node.id}" has an invalid cron schedule `
                    + `"${schedule}": ${e instanceof Error ? e.message : String(e)}`);
            }
        }
    }

    /**
     * Disarm and remove the CronService jobs of a workflow's cron/scheduled-
     * query trigger nodes. Called by WorkflowConfigService.deleteWorkflow so
     * a deleted workflow's schedule does not keep ticking (and error-logging
     * "no longer exists") until restart.
     */
    public unregisterScheduledTriggers(workflow: Workflow): void {
        const workflowHid = workflow._hid.toString();
        for (const node of workflow.nodes) {
            if (node.nodeType !== CRON_TRIGGER_ID && node.nodeType !== SCHEDULED_QUERY_TRIGGER_ID) { continue; }
            CronService.getInstance().unregister(`workflow:${workflowHid}:${node.id}`);
        }
    }

    /**
     * (Re-)register one CronService job per cron/scheduled-query trigger node
     * of every workflow. Called at init and again after workflow create/
     * update (re-registration replaces the armed cron); workflow DELETION
     * disarms via unregisterScheduledTriggers. Known limitation: triggers
     * removed from a workflow via update keep a dead cron job until restart —
     * its handler reloads the config, finds no matching node and does
     * nothing.
     */
    public syncScheduledTriggers(): void {
        for (const workflow of WorkflowConfigService.getInstance().getWorkflows().data) {
            // Disabled workflows keep their config but must not run — disarm
            // any previously registered schedules instead of registering.
            if (workflow.disabled) {
                this.unregisterScheduledTriggers(workflow);
                continue;
            }
            const workflowHid = workflow._hid.toString();
            for (const node of workflow.nodes) {
                if (node.nodeType !== CRON_TRIGGER_ID && node.nodeType !== SCHEDULED_QUERY_TRIGGER_ID) { continue; }
                const schedule = ((node.config ?? {}) as ICronTriggerConfig).schedule;
                if (typeof schedule !== "string" || schedule.length === 0) {
                    consoleError(`Workflow "${workflow.name}": trigger node "${node.id}" has no cron schedule — skipped`);
                    continue;
                }
                const isQuery = node.nodeType === SCHEDULED_QUERY_TRIGGER_ID;
                const nodeId = node.id;
                try {
                    CronService.getInstance().register({
                        name: `workflow:${workflowHid}:${nodeId}`,
                        schedule,
                        handler: () => isQuery
                            ? this.fireScheduledQueryTrigger(workflowHid, nodeId)
                            : this.fireScheduledTrigger(workflowHid, nodeId),
                    });
                } catch (e) {
                    // One workflow's broken schedule must not abort the sync
                    // for the rest (register arms the cron when started).
                    consoleError(`Workflow "${workflow.name}": registering schedule for node "${nodeId}" failed`, e);
                }
            }
        }
    }

    /** Fire a cron trigger tick: creates one job. Loads the workflow fresh
     *  (the config may have changed since the cron was registered). Workflows
     *  without runAs are skipped inside the job creation (no actor). */
    public async fireScheduledTrigger(workflowHid: string, nodeId: string): Promise<void> {
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid);
        const node = workflow?.nodes.find(n => n.id === nodeId && n.nodeType === CRON_TRIGGER_ID);
        if (!workflow || !node) {
            consoleError(`Scheduled trigger ${workflowHid}/${nodeId} no longer exists — skipped`);
            return;
        }
        // Belt and braces — sync disarms schedules of disabled workflows, but
        // the config may have flipped between arming and this tick.
        if (workflow.disabled) { return; }
        const occurrence: ICronTriggerOccurrence = {
            scheduledAt: new Date().toISOString(),
            schedule: String(((node.config ?? {}) as ICronTriggerConfig).schedule ?? ""),
        };
        await this._createJob(workflow, node, occurrence, undefined);
    }

    /** Fire a scheduled-query trigger tick: queries matching records with the
     *  workflow's runAs identity (Provider layer → permission-correct) and
     *  creates one job per record that passes the refire guard. */
    public async fireScheduledQueryTrigger(workflowHid: string, nodeId: string): Promise<void> {
        const workflow = WorkflowConfigService.getInstance().getWorkflowById(workflowHid);
        const node = workflow?.nodes.find(n => n.id === nodeId && n.nodeType === SCHEDULED_QUERY_TRIGGER_ID);
        if (!workflow || !node) {
            consoleError(`Scheduled query trigger ${workflowHid}/${nodeId} no longer exists — skipped`);
            return;
        }
        if (workflow.disabled) { return; }
        // The query needs an identity — unlike the plain cron trigger this
        // cannot fall back to "skip inside job creation": the read itself is
        // permission-gated.
        const runAsHid = workflow.runAs;
        if (!runAsHid) {
            consoleError(`Workflow "${workflow.name}": scheduled query trigger requires runAs — skipped`);
            return;
        }
        const config = (node.config ?? {}) as IScheduledQueryTriggerConfig;
        if (!config.bundle || !config.entity) {
            consoleError(`Workflow "${workflow.name}": scheduled query trigger "${nodeId}" needs bundle and entity — skipped`);
            return;
        }
        const bundle = config.bundle;
        const entity = config.entity;

        let user: User;
        try {
            user = await UserService.getInstance().getUserById(runAsHid);
        } catch (e) {
            consoleError(`Workflow "${workflow.name}": scheduled query runAs user could not be resolved`, e);
            return;
        }

        // UNREADABLE conditions fire NOTHING: a silent match-all would fan
        // out one job per readable record every tick.
        const parsedConditions = parseConditions(config.conditions);
        if (parsedConditions === undefined) {
            consoleError(`Workflow "${workflow.name}": scheduled query trigger "${nodeId}" has invalid conditions — `
                + "expected a Mongo-style filter object (or a JSON string of one); firing nothing");
            return;
        }

        // Resolve {{...}} expressions in the conditions against the system
        // context (+ the runAs identity), so relative-date conditions like
        // `updatedAt: { $lt: "{{date(now-7d)}}" }` and currentUser pills work
        // instead of comparing the literal template string.
        let conditions: Record<string, unknown>;
        try {
            // Credentials never enter the context, same as the execution user in Engine.
            const contextData = { currentUser: { values: stripSensitive(user.schema, user.cloneValues()) as Record<string, unknown> } };
            const resolverContext: ResolverContext = {
                ...ContextService.getInstance().getSystemResolverContext(),
                resolvePath: (contextKey: string, path: string): unknown =>
                    resolveContextValue(contextData, contextKey, path),
            };
            conditions = resolveExpressionsDeep(parsedConditions, resolverContext) as Record<string, unknown>;
        } catch (e) {
            consoleError(`Workflow "${workflow.name}": resolving scheduled query conditions failed`, e);
            return;
        }

        // `limit` caps JOBS CREATED per tick, not records queried: the query
        // pages through ALL matches (ascending updatedAt for a deterministic
        // scan order), so records beyond the page size are never starved by
        // the refire guard re-returning the same already-guarded top page.
        const fireLimit = Math.max(1, config.limit ?? SCHEDULED_QUERY_DEFAULT_LIMIT);
        const scheduledAt = new Date().toISOString();
        const stateStore = TriggerStateStore.getInstance();
        let fired = 0;
        let skip = 0;
        for (;;) {
            let result: { data: Array<Record<string, unknown>>; length: number };
            try {
                result = await ContentResolver.getInstance().findContent({
                    user,
                    bundle,
                    entity,
                    filter: { _hid: "", fields: conditions } as IFilter,
                    sort: { updatedAt: 1 },
                    limit: fireLimit,
                    skip,
                });
            } catch (e) {
                // A permission-denied query fires nothing — the resolver gate
                // throws when the identity may not read at all.
                consoleError(`Workflow "${workflow.name}": scheduled query failed`, e);
                return;
            }

            for (let index = 0; index < result.data.length; index++) {
                const content = result.data[index];
                try {
                    const contentHid = String(content._hid ?? "");
                    if (!contentHid) { continue; }
                    const contentUpdatedAt = this._asDate(content.updatedAt);

                    // The record's tenant is the job's: what its nodes read and write (a reminder
                    // sent from that tenant's mailbox) belongs to it, not to the default tenant.
                    const tenant = hidOf(content.tenant);
                    const occurrence: IScheduledQueryOccurrence = {
                        content,
                        contentHid,
                        bundle,
                        entity,
                        scheduledAt,
                        ...(tenant ? { tenant } : {}),
                    };
                    // Refire guard, claimed atomically by
                    // _createJob right before the insert (after the
                    // concurrency-policy decision, so a dropped trigger does
                    // not consume the record state): at-most-once per record
                    // state even across instances. Only actual job creations
                    // count toward the fire limit — guarded records are
                    // skipped for free.
                    const job = await this._createJob(workflow, node, occurrence, undefined, {
                        beforeCreate: () => stateStore.tryMarkFired({ workflowHid, nodeId, contentHid, contentUpdatedAt }),
                    });
                    if (job) { fired++; }
                    if (fired >= fireLimit) {
                        const remaining = result.length - (skip + index + 1);
                        if (remaining > 0) {
                            // A capped backlog must be visible, not silent.
                            const message = `Workflow "${workflow.name}": scheduled query trigger "${nodeId}" hit its `
                                + `fire limit of ${fireLimit} this tick — ${remaining} matching records were not `
                                + `scanned yet and are picked up on subsequent ticks`;
                            consoleError(message);
                            EventLogService.getInstance().emit({
                                source: ["system", "workflow", workflowHid, nodeId],
                                action: "warning",
                                name: "workflow:scheduledQuery:fireLimit",
                                payload: { content: workflowHid, data: { message, fireLimit, remaining } },
                            });
                        }
                        return;
                    }
                } catch (e) {
                    // One broken record must not abort the fan-out for the rest.
                    consoleError(`Workflow "${workflow.name}": scheduled query fire for ${String(content._hid)} failed`, e);
                }
            }

            skip += result.data.length;
            // Short page → all matches scanned this tick.
            if (result.data.length < fireLimit) { return; }
        }
    }

    private _asDate(value: unknown): Date | undefined {
        if (value instanceof Date) { return value; }
        if (typeof value === "string" || typeof value === "number") {
            const date = new Date(value);
            if (!Number.isNaN(date.getTime())) { return date; }
        }
        // Duck-typed fallback: Dates that crossed a realm boundary (e.g. the
        // jest VM sandbox) fail `instanceof` although they are Dates.
        if (typeof value === "object" && value !== null
            && typeof (value as Date).getTime === "function") {
            const time = (value as Date).getTime();
            if (Number.isFinite(time)) { return new Date(time); }
        }
        return undefined;
    }

    private async _onContentEvent(event: EventLog): Promise<void> {
        const [, bundleName, entityName, contentHid] = event.values.source;
        const data = (event.values.payload?.data ?? {}) as Record<string, unknown>;
        // A write that asked to start no workflow (see IContentEvent.skipWorkflowTriggering).
        if (data.skipWorkflowTriggering === true) { return; }
        // A write of a background job starts its workflows in the background too.
        const causedInBackground = (data.cause as { background?: unknown } | undefined)?.background === true;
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
            if (workflow.disabled) { continue; }
            for (const node of workflow.nodes) {
                if (node.nodeType !== CONTENT_TRIGGER_ID) { continue; }
                try {
                    if (!trigger.matches((node.config ?? {}) as IContentEventTriggerConfig, occurrence)) { continue; }
                    await this._createJob(workflow, node, occurrence, occurrence.actor, { causedInBackground });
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
        /** Selects one of several manual trigger nodes by its configured
         *  `key`; omissible while the workflow has exactly one. */
        triggerKey?: string;
    }): Promise<IWorkflowJobRecord | undefined> {
        return this.triggerExternal({ ...args, source: "manual" });
    }

    /**
     * Shared entry of all explicitly fired trigger sources (REST manual call,
     * menu action button, phone home-screen card, scanned herp code; later:
     * bulk, webhook). Selects the source's trigger node by `key`, validates the
     * source-specific payload (menu: the entity gate; scan: the payload
     * schema, see _validateScanPayload) and creates the job. Callers check the
     * execute permission BEFORE this runs, so no payload is looked at for a
     * caller who may not fire the trigger.
     */
    public async triggerExternal(args: {
        workflow: Workflow;
        source: ExternalTriggerSource;
        userHid: string;
        data?: Record<string, unknown>;
        /** Ambient tenant of the triggering request; data nodes forward it. */
        tenant?: string;
        /** Selects one of several trigger nodes of the source's type by its
         *  configured `key`; omissible while the workflow has exactly one. */
        triggerKey?: string;
        /** Menu source: hid of the record open where the button was pressed. */
        contentId?: string;
    }): Promise<IWorkflowJobRecord | undefined> {
        if (args.workflow.disabled) {
            throw new DataError({ message: `Workflow "${args.workflow.name}" is disabled`, variant: "warning" });
        }
        const node = this.selectExternalTriggerNode(args.workflow, args.source, args.triggerKey);
        const occurrence: Record<string, unknown> = {
            data: args.source === "scan" ? await this._validateScanPayload(node, args.data, args.tenant) : args.data ?? {},
            actor: args.userHid,
            tenant: args.tenant,
            // How the run was started — workflows may branch on it.
            source: args.source,
        };
        let beforeCreate: (() => Promise<boolean>) | undefined;
        if (args.source === "menu") {
            this._checkMenuTriggerGate(args.workflow, node, args.contentId);
            occurrence.contentId = args.contentId;
            const config = (node.config ?? {}) as { once?: unknown };
            if (config.once === true) {
                const contentId = args.contentId;
                if (!contentId) {
                    throw new Error(`Workflow "${args.workflow.name}": the menu trigger fires once per record — none was passed`);
                }
                const block = await this._onceGuardBlock(args.workflow, node, contentId);
                if (block) { throw this._onceGuardRefusal(args.workflow, block); }
                // Race backstop: the check above and the insert are apart —
                // re-check inside the serialized creation chain, where no
                // second creation can interleave.
                beforeCreate = () => this._onceGuardBlock(args.workflow, node, contentId).then(found => found === undefined);
            }
        }
        return this._createJob(args.workflow, node, occurrence, args.userHid, { beforeCreate });
    }

    /**
     * Starts every active workflow that listens to a signal (trigger "Started by another workflow"),
     * for the node "Start other workflows" of a running workflow. The listeners start in the order
     * of their triggers (`order`), those without a number after them by name. Each run is created
     * like any other (concurrency policy, runAs of the started workflow, else the caller's user as
     * actor) and sees the caller and the chain of workflows that led to it. Two guards, checked
     * before anything is started: a chain is at most WORKFLOW_START_CHAIN_MAX_LEVELS deep, and no
     * workflow is part of a chain twice. A run that cannot be created stops the call, or is
     * listed under `failed` with `continueOnFailure`.
     */
    public async startBySignal(args: {
        signal: string;
        data: Record<string, unknown>;
        /** The user the calling run acts as: the actor of the started runs. */
        actorHid: string;
        /** The tenant of the calling run. */
        tenant?: string;
        /** The calling workflow and run, and the workflows that led to the caller (without it). */
        caller: { workflow: string; job: string; chain: ReadonlyArray<string> };
        continueOnFailure?: boolean;
    }): Promise<IStartBySignalResult> {
        const signal = args.signal.trim();
        const listeners: Array<{ workflow: Workflow; node: IWorkflowNode; order: number }> = [];
        for (const workflow of WorkflowConfigService.getInstance().getWorkflows().data) {
            if (workflow.disabled) { continue; }
            for (const node of workflow.nodes) {
                if (node.nodeType !== STARTED_BY_WORKFLOW_TRIGGER_ID || signalOf(node) !== signal) { continue; }
                const order = ((node.config ?? {}) as { order?: unknown }).order;
                listeners.push({ workflow, node, order: typeof order === "number" && Number.isFinite(order) ? order : Number.POSITIVE_INFINITY });
            }
        }
        listeners.sort((a, b) => a.order - b.order || a.workflow.name.localeCompare(b.workflow.name));
        const result: IStartBySignalResult = { started: [], dropped: [], failed: [] };
        if (listeners.length === 0) { return result; }

        // The chain the started runs carry: every workflow that led to them, the caller last.
        const chain = [...args.caller.chain, args.caller.workflow];
        if (chain.length >= WORKFLOW_START_CHAIN_MAX_LEVELS) {
            throw new Error(`The signal "${signal}" would start a workflow on level ${chain.length + 1}: `
                + `workflows may start each other at most ${WORKFLOW_START_CHAIN_MAX_LEVELS} levels deep`);
        }
        const repeated = listeners.find(listener => chain.includes(listener.workflow._hid.toString()));
        if (repeated) {
            throw new Error(`The signal "${signal}" would start the workflow "${repeated.workflow.name}" again: `
                + "it is already part of this chain of workflows");
        }

        // The runs a background job starts run in the background too.
        const causedInBackground = currentJobCause()?.background === true;
        for (const { workflow, node } of listeners) {
            const occurrence: Record<string, unknown> = {
                // Cloned: the runs of several listeners must never share one object.
                data: structuredClone(args.data),
                actor: args.actorHid,
                tenant: args.tenant,
                // How the run was started — workflows may branch on it.
                source: "workflow",
                caller: { workflow: args.caller.workflow, job: args.caller.job, chain },
            };
            const entry = { workflow: workflow._hid.toString(), name: workflow.name };
            try {
                const job = await this._createJob(workflow, node, occurrence, args.actorHid, { causedInBackground });
                if (job) {
                    result.started.push({ ...entry, job: job._id });
                } else {
                    result.dropped.push(entry);
                }
            } catch (e) {
                if (!args.continueOnFailure) { throw e; }
                result.failed.push({ ...entry, error: e instanceof Error ? e.message : String(e) });
            }
        }
        return result;
    }

    /** Once-guard state of a menu trigger for a record: the job that blocks
     *  another start — an active or done one ("ran"), or unresolved leftovers
     *  of an earlier run (JobStore.findBlockingJobForTrigger). */
    private _onceGuardBlock(workflow: Workflow, node: IWorkflowNode, contentId: string): Promise<ITriggerBlock | undefined> {
        return JobStore.getInstance().findBlockingJobForTrigger(workflow._hid.toString(), node.id, contentId);
    }

    /** Has the menu trigger already run for the record (an active or done
     *  job)? The button state; unresolved leftovers keep the button enabled
     *  so that pressing it explains the block (_onceGuardRefusal). */
    public async hasAlreadyRun(workflow: Workflow, node: IWorkflowNode, contentId: string): Promise<boolean> {
        return (await this._onceGuardBlock(workflow, node, contentId))?.reason === "ran";
    }

    private _onceGuardRefusal(workflow: Workflow, block: ITriggerBlock): Error {
        if (block.reason === "ran") { return new Error(`Workflow "${workflow.name}" already ran for this record`); }
        // One message for every cause (failed undo, cancelled or crashed after creating
        // records); the run's trace names the cause and the records.
        return new DataError({
            message: "A previous run for this record left records behind that were not undone. "
                + "An administrator must check them and resolve that run before the workflow can run again.",
            details: `workflow ${workflow.name}: job ${block.jobId} left records that were not undone`,
        });
    }

    /** The source's trigger node, selected by its configured `key` —
     *  omissible while the workflow has exactly one node of that type.
     *  Public: the resolver's trigger-info endpoint reuses the selection. */
    public selectExternalTriggerNode(workflow: Workflow, source: ExternalTriggerSource, triggerKey?: string): IWorkflowNode {
        const nodeTypeId = EXTERNAL_TRIGGER_NODE_TYPES[source];
        const label = `${source} trigger`;
        const candidates = workflow.nodes.filter(n => n.nodeType === nodeTypeId);
        if (triggerKey !== undefined) {
            // Trimmed on both sides — the config-app uniqueness gate
            // validates trimmed keys, so matching must not be stricter.
            const wanted = triggerKey.trim();
            const node = candidates.find(n => (((n.config ?? {}) as { key?: string }).key ?? "").trim() === wanted);
            if (!node) {
                throw new NotFoundError({ message: `Workflow "${workflow.name}" has no ${label} with key "${triggerKey}"` });
            }
            return node;
        }
        if (candidates.length === 1) {
            return candidates[0];
        }
        if (candidates.length === 0) {
            throw new NotFoundError({ message: `Workflow "${workflow.name}" has no ${label}` });
        }
        const keys = candidates
            .map(n => ((n.config ?? {}) as { key?: string }).key)
            .filter((key): key is string => typeof key === "string" && key.length > 0);
        throw new NotFoundError({
            message: `Workflow "${workflow.name}" has several ${label}s — `
                + `pass \`trigger\` with one of: ${keys.join(", ")}`,
        });
    }

    /**
     * The payload of a scan start, validated by the scan trigger's
     * `payloadSchema`: at most SCAN_CODE_MAX_BYTES as JSON; without a schema
     * it must be empty. Keys the schema does not declare are DROPPED, not
     * refused — a printed code outlives schema edits, so removing a payload
     * field must not break the labels already on the shelf (a new required
     * field still does). The rest is a strict build of the schema, whose
     * fields never resolve expressions (WorkflowUserFormSchema strips
     * `expressions`): a scanned `{{…}}` stays literal text. It runs the preparation pass of a
     * write, so a time value gets the zone of the request's tenant, else of the default tenant.
     */
    private async _validateScanPayload(node: IWorkflowNode, data: Record<string, unknown> | undefined, tenant: string | undefined): Promise<Record<string, unknown>> {
        const payload = data ?? {};
        const bytes = Buffer.byteLength(JSON.stringify(payload), "utf8");
        if (bytes > SCAN_CODE_MAX_BYTES) {
            throw new ValidationError({
                path: ["data"],
                message: `The scan payload has ${bytes} bytes — at most ${SCAN_CODE_MAX_BYTES} are allowed`,
            });
        }
        const schema = scanPayloadSchema(((node.config ?? {}) as { payloadSchema?: unknown }).payloadSchema);
        if (!schema) {
            const [first] = Object.keys(payload);
            if (first !== undefined) {
                throw new ValidationError({ path: ["data", first], message: "This scan trigger takes no payload" });
            }
            return {};
        }
        const declared = Object.keys(schema.fields);
        const known = Object.fromEntries(Object.entries(payload).filter(([name]) => declared.includes(name)));
        return await schema.buildInput(known, tenant) as Record<string, unknown>;
    }

    /**
     * Entity gate of a menu trigger: with a configured bundle/entity (names,
     * like all node-config bindings) the button's record must exist and
     * match. Without a gate any record — or none — passes.
     */
    private _checkMenuTriggerGate(workflow: Workflow, node: IWorkflowNode, contentId: string | undefined): void {
        const config = (node.config ?? {}) as { bundle?: string; entity?: string };
        const gateBundle = (config.bundle ?? "").trim();
        const gateEntity = (config.entity ?? "").trim();
        if (!gateBundle && !gateEntity) { return; }
        const ref = parseContentHid(contentId ?? "");
        if (!ref) {
            throw new Error(`Workflow "${workflow.name}": the menu trigger requires a record of `
                + `${gateBundle || "*"}/${gateEntity || "*"} — none was passed`);
        }
        const { bundle: bundleName, entity: entityName } = ref;
        if ((gateBundle && bundleName !== gateBundle) || (gateEntity && entityName !== gateEntity)) {
            throw new Error(`Workflow "${workflow.name}": the menu trigger only accepts records of `
                + `${gateBundle || "*"}/${gateEntity || "*"} (got ${bundleName}/${entityName})`);
        }
    }

    private _createJob(
        workflow: Workflow,
        triggerNode: IWorkflowNode,
        occurrence: Record<string, unknown>,
        actorHid: string | undefined,
        options: ICreateJobOptions = {},
    ): Promise<IWorkflowJobRecord | undefined> {
        const next = this._creationChain.then(() =>
            this._createJobSerialized(workflow, triggerNode, occurrence, actorHid, options));
        // Keep the chain alive on failures; the caller still sees the error.
        this._creationChain = next.catch(() => undefined);
        return next;
    }

    private async _createJobSerialized(
        workflow: Workflow,
        triggerNode: IWorkflowNode,
        occurrence: Record<string, unknown>,
        actorHid: string | undefined,
        options: ICreateJobOptions,
    ): Promise<IWorkflowJobRecord | undefined> {
        const { beforeCreate } = options;
        const store = JobStore.getInstance();
        const concurrencyKey = this._resolveConcurrencyKey(workflow, occurrence);
        const priority: WorkflowPriority = workflow.priority === "background" || options.causedInBackground ? "background" : "normal";
        /** coalesce: the waiting job of the key this start joins instead of creating one. */
        let joined: IWorkflowJobRecord | undefined;

        // Concurrency policy: parallel is the default and needs no check.
        // The others are decided against the active siblings on the same key.
        const policy = workflow.concurrency?.policy ?? "parallel";
        if (policy !== "parallel") {
            const active = await store.findActive(String(workflow._hid), concurrencyKey);
            if (policy === "drop" && active.length > 0) { return undefined; }
            if (policy === "coalesce") {
                // Only a run this start would equal: the same trigger, the same user it runs as, the same tenant.
                const runsAs = workflow.runAs ? String(workflow.runAs) : actorHid;
                joined = active.find(sibling => notBegun(sibling)
                    && sibling.nodeRuns[0]?.nodeId === triggerNode.id
                    && (sibling.runAsHid ?? sibling.triggeredByHid) === runsAs
                    // A stored job holds null where the start holds nothing.
                    && (sibling.context.trigger.tenant ?? null) === (occurrence.tenant ?? null));
            }
            if (policy === "cancelRunning") {
                for (const sibling of active) {
                    if (!(await store.requestCancel(sibling._id))) { continue; }
                    try {
                        await WorkflowTaskService.getInstance().cancelForJob(sibling._id);
                    } catch (e) {
                        consoleError(`Task cancel cascade for ${sibling._id} failed`, e);
                    }
                }
            }
            // queue, coalesce: create as pending; the runner defers it while an
            // older sibling is active (checked at claim time).
        }

        const runAsHid = workflow.runAs;
        const triggeredByHid = actorHid;
        if (!runAsHid && !triggeredByHid) {
            consoleError(`Workflow "${workflow.name}": trigger without actor and no runAs — skipped`);
            return undefined;
        }

        if (beforeCreate && !(await beforeCreate())) { return undefined; }

        if (joined) {
            // A normal start does not wait for the runner to be idle.
            if (priority === "normal" && joined.priority === "background" && await store.raisePriority(joined._id)) {
                RunnerHost.getInstance().poke();
                return { ...joined, priority: "normal" };
            }
            return joined;
        }

        const now = new Date();
        const context: IJobContext = {
            trigger: occurrence,
            // Cloned: trigger and node outputs must never share one object.
            nodes: { [triggerNode.id]: structuredClone(occurrence) },
            vars: {},
            // `satisfies` pins the seeded keys to the SHARED meta-path list —
            // the designer's pill picker and condition options read the same
            // constant, so adding/renaming a key here breaks the build until
            // herp-types (and with it both designer surfaces) follows.
            workflow: {
                name: workflow.name,
                label: workflow.label,
                hid: String(workflow._hid),
                startedAt: now.toISOString(),
            } satisfies Record<(typeof WORKFLOW_JOB_META_PATHS)[number], unknown>,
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
            priority,
        });
        // Live-view side channel (fire-and-forget, publish never throws):
        // in practice a no-op — nobody can observe a job before its id exists.
        JobDocumentService.getInstance().publish(job);
        RunnerHost.getInstance().poke();
        return job;
    }

    /** Resolve the workflow's concurrency key expression against the trigger
     *  occurrence (the only context that exists at creation time). */
    private _resolveConcurrencyKey(workflow: Workflow, occurrence: Record<string, unknown>): string | undefined {
        const key = workflow.concurrency?.key;
        if (!key) { return undefined; }
        if (!hasExpressions(key)) { return key; }
        const data = { trigger: { values: occurrence } };
        const resolved = resolve(key, {
            ...ContextService.getInstance().getSystemResolverContext(),
            resolvePath: (contextKey: string, path: string) => resolveContextValue(data, contextKey, path),
        });
        return resolved === undefined || resolved === null ? undefined : String(resolved);
    }
}

export default WorkflowTriggerService;
